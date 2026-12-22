"use client";

import React from "react";
import { motion } from "motion/react";

export interface ContainerScrollProps {
  titleComponent: string | React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const ContainerScroll: React.FC<ContainerScrollProps> = ({
  titleComponent,
  children,
  className = "",
}) => {
  return (
    <div
      data-station-stage="stabilized"
      className={`flex items-start justify-center relative px-2 pt-2 pb-6 sm:px-6 sm:pt-4 sm:pb-10 md:px-10 ${className}`}
    >
      <div className="w-full relative space-y-4 sm:space-y-5" style={{ perspective: "1200px" }}>
        <Header titleComponent={titleComponent} />
        <Card>{children}</Card>
      </div>
    </div>
  );
};

export const Header: React.FC<{
  translateY?: unknown;
  titleComponent: string | React.ReactNode;
}> = ({ titleComponent }) => {
  return (
    <div className="max-w-5xl mx-auto text-center px-2">
      {titleComponent}
    </div>
  );
};

export const Card: React.FC<{
  rotateX?: unknown;
  scale?: unknown;
  children: React.ReactNode;
}> = ({ children }) => {
  return (
    <motion.div
      initial={{ opacity: 0.94, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      style={{
        boxShadow:
          "0 20px 45px -15px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(245, 158, 11, 0.14)",
      }}
      className="max-w-6xl mx-auto w-full border border-zinc-700/90 p-1.5 sm:p-3 bg-[#141417]/95 rounded-[20px] sm:rounded-[28px] shadow-2xl relative overflow-hidden"
    >
      {/* Brushed Brass Hairline Accent */}
      <div className="absolute inset-0 pointer-events-none rounded-[20px] sm:rounded-[28px] border border-amber-500/20" />
      <div className="h-full w-full overflow-hidden rounded-[15px] sm:rounded-[22px] bg-zinc-950 border border-zinc-800/80">
        {children}
      </div>
    </motion.div>
  );
};
