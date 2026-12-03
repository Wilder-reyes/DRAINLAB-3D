import VistaAgente from "@/components/views/VistaAgente";
import {Logo} from "./Shell";
export function AppShell(){return <div className="flex h-full min-w-0 flex-col"><header className="flex h-16 shrink-0 items-center justify-between border-b border-line bg-white px-5"><Logo/><div className="text-right"><p className="text-sm font-semibold text-fg">Ingeniería preventiva</p><p className="text-xs text-muted">Piura · análisis preliminar · v0.73-candidate</p></div></header><main className="min-h-0 flex-1"><VistaAgente/></main></div>}
