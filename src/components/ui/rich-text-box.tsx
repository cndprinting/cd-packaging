"use client";

// A ticket text box with FileMaker-style formatting (Carrie 12/7/26): select words,
// right-click, then Size / Style / Text Color. Keyboard: Ctrl+B, Ctrl+I, Ctrl+U.
// Saves the text with inline tags (see lib/rich-text) when you leave the box.
import { useEffect, useRef, useState } from "react";
import { parseLine, runsToLine, runStyle, SIZE_EM, TEXT_COLORS, type Run } from "@/lib/rich-text";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function toHtml(value: string): string {
  return String(value || "").split(/\r?\n/).map((line) => {
    const inner = parseLine(line).map((r) => {
      const css = [r.b && "font-weight:800", r.i && "font-style:italic", r.u && "text-decoration:underline", r.s && `font-size:${SIZE_EM[r.s]}em`, r.c && `color:#${r.c}`].filter(Boolean).join(";");
      return css ? `<span style="${css}">${esc(r.text)}</span>` : esc(r.text);
    }).join("");
    return `<div>${inner || "<br>"}</div>`;
  }).join("");
}

const hex = (rgb: string) => {
  const m = rgb.match(/\d+/g);
  return m ? m.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, "0")).join("") : "";
};

/** Read the box back into tagged text, from how each piece of text actually looks. */
function fromDom(root: HTMLElement): string {
  const base = getComputedStyle(root);
  const baseColor = hex(base.color), baseSize = parseFloat(base.fontSize) || 14, baseWeight = Number(base.fontWeight) || 400;
  const lines: Run[][] = [[]];
  const newLine = () => lines.push([]);
  const underlined = (el: Element | null) => {
    for (let e = el; e && e !== root; e = e.parentElement) if (getComputedStyle(e).textDecorationLine.includes("underline") || e.tagName === "U") return true;
    return false;
  };
  const walk = (node: Node, first: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent || "").replace(/ /g, " ").replace(/\r?\n/g, " ");
      if (!text) return;
      const el = node.parentElement!;
      const cs = getComputedStyle(el);
      const r: Run = { text };
      if ((Number(cs.fontWeight) || 400) >= 600 && (Number(cs.fontWeight) || 400) > baseWeight) r.b = true;
      if (cs.fontStyle === "italic") r.i = true;
      if (underlined(el)) r.u = true;
      const ratio = (parseFloat(cs.fontSize) || baseSize) / baseSize;
      if (ratio > 1.5) r.s = "x"; else if (ratio > 1.15) r.s = "l";
      const c = hex(cs.color);
      if (c && c !== baseColor) r.c = c;
      lines[lines.length - 1].push(r);
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === "BR") { newLine(); return; }
    const block = node !== root && /^(DIV|P|LI)$/.test(node.tagName);
    if (block && !first && lines[lines.length - 1].length) newLine();
    node.childNodes.forEach((ch, i) => walk(ch, first && i === 0));
    if (block && node.nextSibling && !(node.lastChild instanceof HTMLElement && node.lastChild.tagName === "BR")) newLine();
  };
  walk(root, true);
  const out = lines.map(runsToLine);
  while (out.length > 1 && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

type Menu = { x: number; y: number };

export function RichTextBox({ value, onSave, rows = 3, label, className, style, singleLine, placeholder, placeholderAt = "left-3 top-2 right-3" }: { placeholder?: string; placeholderAt?: string; value: string; onSave: (v: string) => void; rows?: number; label: string; className?: string; style?: React.CSSProperties; singleLine?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const saved = useRef(value || "");
  const range = useRef<Range | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [empty, setEmpty] = useState(!value);
  const check = () => setEmpty(!(ref.current?.textContent || "").trim());

  useEffect(() => {
    // Only reload from outside while the box isn't being typed in.
    if (ref.current && document.activeElement !== ref.current && (value || "") !== saved.current) { ref.current.innerHTML = toHtml(value); saved.current = value || ""; check(); }
  }, [value]);
  useEffect(() => { if (ref.current) ref.current.innerHTML = toHtml(value); saved.current = value || ""; // first paint
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useMenuClose(!!menu, () => setMenu(null));

  const save = () => {
    if (!ref.current) return;
    const v = fromDom(ref.current);
    if (v !== saved.current) { saved.current = v; onSave(v); }
  };
  const restore = () => {
    ref.current?.focus();
    const sel = window.getSelection();
    if (range.current && sel) { sel.removeAllRanges(); sel.addRange(range.current); }
  };
  const apply = (fn: () => void) => {
    restore();
    document.execCommand("styleWithCSS", false, "true");
    fn();
    setMenu(null);
    save();
  };
  const setSize = (s: "" | "l" | "x") => apply(() => {
    document.execCommand("fontSize", false, "7");
    ref.current?.querySelectorAll<HTMLElement>('font[size="7"], span[style*="xxx-large"]').forEach((el) => { el.removeAttribute("size"); el.style.fontSize = s ? `${SIZE_EM[s]}em` : "1em"; });
  });
  const toggle = (cmd: "bold" | "italic" | "underline") => apply(() => document.execCommand(cmd));
  const regular = () => apply(() => { for (const c of ["bold", "italic", "underline"] as const) if (document.queryCommandState(c)) document.execCommand(c); });
  const color = (c: string) => apply(() => document.execCommand("foreColor", false, `#${c}`));

  const onContext = (e: React.MouseEvent) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !ref.current?.contains(sel.anchorNode)) return; // nothing selected: the normal menu (paste etc.)
    e.preventDefault();
    range.current = sel.getRangeAt(0).cloneRange();
    setMenu({ x: Math.min(e.clientX, window.innerWidth - 240), y: Math.min(e.clientY, window.innerHeight - 260) });
  };

  return (
    <div className="relative">
      {placeholder && empty && <div aria-hidden className={`pointer-events-none absolute ${placeholderAt} ${singleLine ? "truncate" : "whitespace-pre-line"} text-sm text-gray-400`}>{placeholder}</div>}
      <div
        ref={ref}
        onInput={check}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline={singleLine ? "false" : "true"}
        aria-label={label}
        title="Select words and right-click to change size, style or color"
        className={className || "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"}
        style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontWeight: 400, ...style, ...(singleLine ? {} : { minHeight: `${rows * 1.5 + 0.5}em` }) }}
        onBlur={() => { if (!menu) save(); }}
        onContextMenu={onContext}
        onPaste={(e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); }}
        onKeyDown={(e) => { if (singleLine && e.key === "Enter") { e.preventDefault(); ref.current?.blur(); return; } if ((e.ctrlKey || e.metaKey) && ["b", "i", "u"].includes(e.key.toLowerCase())) { e.preventDefault(); document.execCommand("styleWithCSS", false, "true"); document.execCommand({ b: "bold", i: "italic", u: "underline" }[e.key.toLowerCase()]!); } }}
      />
      {menu && <FormatMenu x={menu.x} y={menu.y} onSize={setSize} onStyle={(k) => (k === "regular" ? regular() : toggle(k))} onColor={color} />}
    </div>
  );
}

/** Closes a format menu on a click outside it or Escape. */
export function useMenuClose(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!(e.target as HTMLElement)?.closest?.("[data-rt-menu]")) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("mousedown", down); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("mousedown", down); window.removeEventListener("keydown", key); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

/** The right-click menu: Size / Style / Text Color (FileMaker style). */
export function FormatMenu({ x, y, onSize, onStyle, onColor }: { x: number; y: number; onSize: (s: "" | "l" | "x") => void; onStyle: (k: "regular" | "bold" | "italic" | "underline") => void; onColor: (c: string) => void }) {
  const [sub, setSub] = useState<"" | "size" | "style" | "color">("");
  const item = "flex w-full items-center justify-between px-3 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-100";
  return (
    <div data-rt-menu role="menu" onMouseDown={(e) => e.preventDefault()} aria-label="Format text" className="fixed z-[100] w-56 rounded-md border border-gray-200 bg-white py-1 shadow-lg" style={{ left: x, top: y, fontFamily: "system-ui, sans-serif", fontWeight: 400, textTransform: "none" }}>
      {sub === "" && <>
        <button type="button" role="menuitem" className={item} onClick={() => setSub("size")}>Size <span aria-hidden>›</span></button>
        <button type="button" role="menuitem" className={item} onClick={() => setSub("style")}>Style <span aria-hidden>›</span></button>
        <button type="button" role="menuitem" className={item} onClick={() => setSub("color")}>Text Color <span aria-hidden>›</span></button>
      </>}
      {sub === "size" && <>
        <button type="button" role="menuitem" className={item} onClick={() => onSize("")}>Normal</button>
        <button type="button" role="menuitem" className={item} onClick={() => onSize("l")}><span style={{ fontSize: "1.2em" }}>Large</span></button>
        <button type="button" role="menuitem" className={item} onClick={() => onSize("x")}><span style={{ fontSize: "1.45em" }}>Extra large</span></button>
      </>}
      {sub === "style" && <>
        <button type="button" role="menuitem" className={item} onClick={() => onStyle("regular")}>Regular</button>
        <button type="button" role="menuitem" className={item} onClick={() => onStyle("bold")}><b>Bold</b></button>
        <button type="button" role="menuitem" className={item} onClick={() => onStyle("italic")}><i>Italic</i></button>
        <button type="button" role="menuitem" className={item} onClick={() => onStyle("underline")}><u>Underline</u></button>
      </>}
      {sub === "color" && (
        <div className="grid grid-cols-5 gap-1.5 p-2">
          {TEXT_COLORS.map(([c, name]) => <button key={c} type="button" role="menuitem" aria-label={name} title={name} onClick={() => onColor(c)} className="h-7 w-7 rounded border border-gray-300 hover:scale-110" style={{ background: `#${c}` }} />)}
        </div>
      )}
      {sub !== "" && <button type="button" className="mt-1 w-full border-t border-gray-100 px-3 py-1 text-left text-xs text-gray-500 hover:bg-gray-50" onClick={() => setSub("")}>‹ Back</button>}
    </div>
  );
}

type Look = Omit<Run, "text">;

/** A date or number box formatted as a whole: right-click for Size / Style / Text Color, or Ctrl+B / I / U. */
export function StyledInput({ look, onLook, style, ...props }: { look: Look | null; onLook: (l: Look | null) => void } & React.InputHTMLAttributes<HTMLInputElement>) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useMenuClose(!!menu, () => setMenu(null));
  const set = (patch: Partial<Look>) => {
    const next: Look = { ...(look || {}), ...patch };
    (Object.keys(next) as (keyof Look)[]).forEach((k) => { if (!next[k]) delete next[k]; });
    setMenu(null);
    onLook(Object.keys(next).length ? next : null);
  };
  const flip = (k: "b" | "i" | "u") => set({ [k]: !look?.[k] });
  return (
    <>
      <input
        {...props}
        title="Right-click to change size, style or color"
        style={{ ...style, ...runStyle({ text: "", ...(look || {}) }) }}
        onContextMenu={(e) => { e.preventDefault(); setMenu({ x: Math.min(e.clientX, window.innerWidth - 240), y: Math.min(e.clientY, window.innerHeight - 260) }); }}
        onKeyDown={(e) => { const k = e.key.toLowerCase(); if ((e.ctrlKey || e.metaKey) && (k === "b" || k === "i" || k === "u")) { e.preventDefault(); flip(k); } }}
      />
      {menu && <FormatMenu x={menu.x} y={menu.y} onSize={(sz) => set({ s: sz || undefined })} onStyle={(k) => (k === "regular" ? set({ b: undefined, i: undefined, u: undefined }) : flip(k === "bold" ? "b" : k === "italic" ? "i" : "u"))} onColor={(c) => set({ c: c === "000000" ? undefined : c })} />}
    </>
  );
}
