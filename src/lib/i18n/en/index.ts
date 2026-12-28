import type { Translation } from "..";
import { app } from "./app";
import { messages } from "./messages";
import { names } from "./names";
import { titles } from "./titles";
import { projects } from "./projects";

export const english: Translation = { ui: { ...projects, ...messages, ...app }, names, titles };
