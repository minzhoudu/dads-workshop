"use client";

import Link from "next/link";
import type { ReactNode } from "react";

/** Sent when the visitor asks for the demo; the router changes the address without a `hashchange`. */
export const START_DEMO = "start-demo";

/** Leads to the demo and starts it. */
export function DemoLink({ className, children }: { className: string; children: ReactNode }) {
  return (
    <Link href="#demo" className={className} onClick={() => window.dispatchEvent(new Event(START_DEMO))}>
      {children}
    </Link>
  );
}
