"use client";

import { createContext, use } from "react";
import { DINARS, type Currency } from "@/lib/currency";

/** The currency the user has chosen, for fields and lists deep inside the price list and an open project. */
export const CurrencyContext = createContext<Currency>(DINARS);

export const useCurrency = () => use(CurrencyContext);
