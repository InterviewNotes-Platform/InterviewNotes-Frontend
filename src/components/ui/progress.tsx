"use client"

import * as React from "react"
import * as ProgressPrimitive from "@radix-ui/react-progress"

import { cn } from "@/lib/utils"

function Progress({
  className,
  value,
  indicatorClassName,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> & { indicatorClassName?: string }) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={cn(
        "bg-primary/20 relative h-2 w-full overflow-hidden rounded-full",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        data-progress-fill=""
        className={cn("bg-primary h-full w-full flex-1 origin-left", indicatorClassName)}
        style={{ transform: `scaleX(${Math.min(1, Math.max(0, (value || 0) / 100))})` }}
      />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
