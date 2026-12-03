export function depthLabel(m:number){return m<.01?Math.round(m*1000).toLocaleString('es-PE')+' mm':m<1?(m*100).toLocaleString('es-PE',{maximumFractionDigits:1})+' cm':m.toLocaleString('es-PE',{maximumFractionDigits:3})+' m';}
export function volumeLabel(m:number){return m.toLocaleString('es-PE',{maximumFractionDigits:m<10?1:0})+' m³';}
