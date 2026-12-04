import { redirect } from "next/navigation";

// Pre-Press & Proofs board removed (company demo 12/4/26). Mike still does the physical
// pre-press; the CSR coordinates with him and the customer directly and ticks
// "Proof approved" on the job ticket (Ready for production?). Old links land on Jobs.
// The old proof records and pre-press fields stay in the database, untouched.
export default function PrepressPage() {
  redirect("/dashboard/jobs");
}
