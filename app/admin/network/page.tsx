import { redirect } from "next/navigation";

/** The old Trade Network address now opens the Contacts Book. */
export default function NetworkRedirect() {
  redirect("/admin/contacts");
}
