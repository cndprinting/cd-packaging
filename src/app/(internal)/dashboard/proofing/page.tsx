import { redirect } from "next/navigation";

// Proofing merged into Pre-Press (11/17/26); Pre-Press removed 12/4/26: the CSR ticks
// Proof approved on the job ticket. Old links land on Jobs.
export default function ProofingPage() {
  redirect("/dashboard/jobs");
}
