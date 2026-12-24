import type { CSSProperties } from 'react';

type GradientFloorProps = {
  className?: string;
  style?: CSSProperties;
};

const gradientFloorStyles = `
.ui-gradient-floor{position:absolute;inset:0;z-index:0;overflow:hidden;pointer-events:none;background:#F4F8FA;isolation:isolate}
.ui-gradient-floor-wash{position:absolute;right:-8%;bottom:-20%;left:-8%;height:min(52vh,440px);border-radius:50%;filter:blur(42px);opacity:.15;transform:translate3d(0,0,0);will-change:transform,opacity}
.ui-gradient-floor-sea{background:radial-gradient(ellipse at 20% 85%,rgba(15,92,110,.9) 0%,rgba(15,92,110,.24) 34%,transparent 72%);animation:ui-gradient-floor-drift-a 18s ease-in-out infinite alternate}
.ui-gradient-floor-lagoon{background:radial-gradient(ellipse at 72% 90%,rgba(20,184,166,.86) 0%,rgba(20,184,166,.23) 38%,transparent 74%);opacity:.13;animation:ui-gradient-floor-drift-b 22s ease-in-out infinite alternate}
.ui-gradient-floor-sky{background:radial-gradient(ellipse at 48% 100%,rgba(186,230,253,.95) 0%,rgba(186,230,253,.3) 42%,transparent 76%);opacity:.18;animation:ui-gradient-floor-drift-c 26s ease-in-out infinite alternate}
@keyframes ui-gradient-floor-drift-a{from{transform:translate3d(-1.5%,1%,0);opacity:.12}to{transform:translate3d(1.5%,-1%,0);opacity:.17}}
@keyframes ui-gradient-floor-drift-b{from{transform:translate3d(1.5%,0,0);opacity:.12}to{transform:translate3d(-1.5%,-1.5%,0);opacity:.16}}
@keyframes ui-gradient-floor-drift-c{from{transform:translate3d(0,1%,0);opacity:.14}to{transform:translate3d(1%,-1%,0);opacity:.18}}
@media(prefers-reduced-motion:reduce){.ui-gradient-floor-wash{animation:none;transform:none;will-change:auto}}
`;

export function GradientFloor({ className = '', style }: GradientFloorProps) {
  return <>
    <style href="ui-gradient-floor" precedence="default">{gradientFloorStyles}</style>
    <div aria-hidden="true" className={`ui-gradient-floor${className ? ` ${className}` : ''}`} style={style}>
      <span className="ui-gradient-floor-wash ui-gradient-floor-sea" />
      <span className="ui-gradient-floor-wash ui-gradient-floor-lagoon" />
      <span className="ui-gradient-floor-wash ui-gradient-floor-sky" />
    </div>
  </>;
}
