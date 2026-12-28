"use client";

import { createContext, use } from "react";
import { deletePart, listParts, renamePart, saveBusinessInfo, savePart } from "@/app/actions";

/** What the open project asks of the server besides saving itself: the user's parts and the workshop details. */
const SERVER = { listParts, savePart, renamePart, deletePart, saveBusinessInfo };

export type WorkspaceServer = typeof SERVER;

/** The demo on the start page answers these itself, from memory. */
export const WorkspaceServerContext = createContext<WorkspaceServer>(SERVER);

export const useWorkspaceServer = () => use(WorkspaceServerContext);
