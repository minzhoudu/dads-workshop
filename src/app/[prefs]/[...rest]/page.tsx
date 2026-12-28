import { notFound } from "next/navigation";

/** Every address no other page answers to, so that "not found" comes in the user's language too. */
export default function Unknown() {
  notFound();
}
