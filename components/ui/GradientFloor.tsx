import type { CSSProperties } from 'react';

type GradientFloorProps = {
  className?: string;
  style?: CSSProperties;
};

const gradientFloorStyles = `
.ui-gradient-floor{position:fixed;inset:0;z-index:0;overflow:hidden;pointer-events:none;background:#F4F8FA}
.ui-gradient-floor-horizon{position:absolute;right:0;bottom:-6vh;left:0;height:52vh;overflow:hidden}
.ui-gradient-floor-field{position:absolute;inset:0;will-change:transform}
.ui-gradient-floor-sea{background:radial-gradient(60% 85% at 28% 95%,rgba(15,92,110,.44) 0%,rgba(15,92,110,.14) 52%,transparent 78%);animation:ui-gradient-floor-drift-a 12s ease-in-out infinite alternate}
.ui-gradient-floor-lagoon{background:radial-gradient(58% 82% at 72% 96%,rgba(13,148,136,.36) 0%,rgba(20,184,166,.12) 55%,transparent 80%);animation:ui-gradient-floor-drift-b 12s ease-in-out infinite alternate}
.ui-gradient-floor-terracotta{background:radial-gradient(45% 65% at 52% 100%,rgba(181,89,35,.24) 0%,transparent 72%);animation:ui-gradient-floor-drift-c 12s ease-in-out infinite alternate}
.ui-gradient-floor-grid{position:absolute;inset:0;background-image:linear-gradient(to right,rgba(15,92,110,.08) 1px,transparent 1px),linear-gradient(to bottom,rgba(15,92,110,.08) 1px,transparent 1px);background-size:48px 48px;transform:perspective(480px) rotateX(58deg) scale(1.5);transform-origin:center bottom;mask-image:linear-gradient(to top,rgba(0,0,0,.65) 0%,transparent 75%);-webkit-mask-image:linear-gradient(to top,rgba(0,0,0,.65) 0%,transparent 75%)}
@keyframes ui-gradient-floor-drift-a{from{transform:translate3d(-1.5%,.8%,0) scale(1)}to{transform:translate3d(1.5%,-.8%,0) scale(1.06)}}
@keyframes ui-gradient-floor-drift-b{from{transform:translate3d(1.2%,.5%,0) scale(1.02)}to{transform:translate3d(-1.4%,-.9%,0) scale(1.08)}}
@keyframes ui-gradient-floor-drift-c{from{transform:translate3d(-.8%,.4%,0) scale(1)}to{transform:translate3d(.8%,-.6%,0) scale(1.05)}}
@media(prefers-reduced-motion:reduce){.ui-gradient-floor-field{animation:none;transform:none;will-change:auto}}
`;

export function GradientFloor({ className = '', style }: GradientFloorProps) {
  return <>
    <style href="ui-gradient-floor" precedence="default">{gradientFloorStyles}</style>
    <div aria-hidden="true" className={`ui-gradient-floor${className ? ` ${className}` : ''}`} style={style}>
      <div className="ui-gradient-floor-horizon">
        <span className="ui-gradient-floor-field ui-gradient-floor-sea" />
        <span className="ui-gradient-floor-field ui-gradient-floor-lagoon" />
        <span className="ui-gradient-floor-field ui-gradient-floor-terracotta" />
        <span className="ui-gradient-floor-grid" />
      </div>
    </div>
  </>;
}
