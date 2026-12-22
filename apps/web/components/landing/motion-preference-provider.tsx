"use client";

import React from "react";
import { MotionConfig } from "motion/react";

export const MotionPreferenceProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
};
