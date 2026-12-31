"use client";

import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { NodeType } from "@/lib/practice-workspace/types";
import type { DNode } from "@/lib/practice-graph/model";
import { NODE_TYPE } from "@/lib/practice-graph/vocabulary";
import { Silhouette } from "./silhouette";

export { Silhouette };
export type ShapeData = { node: DNode; name: string; unnamed: boolean; unexplained: boolean; markers: boolean; connectable: boolean };
export type ShapeFlowNode = Node<ShapeData, "shape">;
export type BoundaryData = { name: string; kind: string };
export type BoundaryFlowNode = Node<BoundaryData, "boundary">;

const GLYPH_TYPES: ReadonlySet<NodeType> = new Set(["client", "gateway", "cache", "worker"]);

/**
 * A component on the canvas: its silhouette and its name, nothing else (`P9-AC-13.6`). The type is not printed (Design D); it is in the
 * accessible name and the Inspector. Text is a React text node only.
 */
function ShapeNodeView({ data, selected }: NodeProps<ShapeFlowNode>) {
   const { node, name, unnamed, unexplained, markers, connectable } = data;
   const size = NODE_TYPE[node.type];
   return (
      <div className={`pg-shape${selected ? " is-selected" : ""}${GLYPH_TYPES.has(node.type) ? " has-glyph" : ""}${connectable ? "" : " is-static"}`} style={{ width: size.w, height: size.h }}>
         <svg className="pg-shape-svg" width={size.w} height={size.h} aria-hidden="true" focusable="false">
            <Silhouette type={node.type} w={size.w} h={size.h} />
         </svg>
         <span className={`pg-shape-label${unnamed ? " is-unnamed" : ""}`}>{name}</span>
         {markers && unexplained ? <span className="pg-dot pg-shape-dot" aria-hidden="true" /> : null}
         {/* Edges anchor to these, so they always exist; on a phone or a read-only attempt they cannot start a connection. */}
         <Handle type="source" position={Position.Top} id="t" isConnectable={connectable} />
         <Handle type="source" position={Position.Right} id="r" isConnectable={connectable} />
         <Handle type="source" position={Position.Bottom} id="b" isConnectable={connectable} />
         <Handle type="source" position={Position.Left} id="l" isConnectable={connectable} />
      </div>
   );
}

export const ShapeNode = memo(ShapeNodeView);

/** A boundary: a dashed frame around its members with its name in the corner. */
function BoundaryNodeView({ data, selected, width, height }: NodeProps<BoundaryFlowNode>) {
   return (
      <div className={`pg-boundary${selected ? " is-selected" : ""}`} style={{ width, height }}>
         <span className="pg-boundary-label">
            {data.name} <span className="pg-boundary-kind">· {data.kind}</span>
         </span>
      </div>
   );
}

export const BoundaryNode = memo(BoundaryNodeView);
