import { motion } from "framer-motion";
import { useApp } from "@/lib/store";
import { MapCanvas } from "@/components/map/MapCanvas";
import { Leyenda, Toggle3D } from "@/components/map/MapOverlays";
import { AgentPanel } from "@/components/agent/AgentPanel";
import { CalcSheet } from "@/components/agent/CalcSheet";
import { entrada } from "./VistaMapa";

export default function VistaDiseno() {
  const escenarioId = useApp((s) => s.escenarioId);
  return (
    <div className="flex h-full gap-4 p-4">
      <motion.div {...entrada(0)} className="relative min-w-0 flex-1 overflow-hidden rounded-panel border border-line bg-[#E8EDF5] shadow-panel">
        <MapCanvas escenarioId={escenarioId} propuestos="rec" escucharFly />
        <Toggle3D className="absolute z-10 left-3 top-3" />
        <Leyenda compacta className="absolute z-10 bottom-3 left-3" />
      </motion.div>
      <motion.aside
        {...entrada(1)}
        aria-label="Agente IA"
        className="surface relative w-[400px] shrink-0 overflow-hidden before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-ai before:to-[#A78BFA]"
      >
        <AgentPanel />
      </motion.aside>
      <CalcSheet />
    </div>
  );
}
