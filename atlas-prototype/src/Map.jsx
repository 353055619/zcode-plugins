import React, { useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Handle,
  Position,
  useReactFlow,
  useViewport,
  ReactFlowProvider,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Plus, Minus, Maximize, CirclePlus } from "lucide-react";
import { icons } from "./data";
function Branch({ data: d }) {
  const Icon = icons[d.icon];
  return (
    <div
      className={
        "branch " +
        (d.active ? "active" : d.path ? "path" : "") +
        (d.parent ? "" : " root")
      }
    >
      {d.parent && <Handle type="target" position={Position.Left} />}
      <button
        title={d.name + (d.count ? " · 点击展开或收起" : "")}
        onClick={d.select}
      >
        <Icon size={23} />
        <span>{d.name}</span>
      </button>
      {d.active && (
        <button
          className="add"
          aria-label="在当前节点添加子功能"
          onClick={d.add}
        >
          <CirclePlus fill="white" stroke="#713bea" size={26} />
        </button>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { branch: Branch };
function Controls() {
  const flow = useReactFlow(),
    { zoom } = useViewport();
  return (
    <div className="controls">
      <button title="缩小" onClick={() => flow.zoomOut()}>
        <Minus />
      </button>
      {Math.round(zoom * 100)}%
      <button title="放大" onClick={() => flow.zoomIn()}>
        <Plus />
      </button>
      <button
        title="适应画布"
        onClick={() =>
          flow.fitView({ padding: 0.045, duration: 250, maxZoom: 1.1 })
        }
      >
        <Maximize size={19} />
      </button>
    </div>
  );
}
function Canvas({ db, selected, open, select, add, focus }) {
  const nodes = [],
    edges = [],
    path = new Set();
  for (let n = db[selected]; n; n = db[n.parent]) path.add(n.id);
  let cursor = 0;
  function layout(id, depth) {
    const n = db[id],
      kids = Object.values(db).filter((c) => c.parent === id);
    let y;
    if (kids.length && open.includes(id)) {
      const start = cursor;
      const ys = kids.map((c) => layout(c.id, depth + 1));
      if (depth > 0) cursor = Math.max(cursor, start + 82, ys.at(-1) + 82);
      y = (ys[0] + ys.at(-1)) / 2;
    } else {
      y = cursor;
      cursor += depth === 1 ? 83 : 70;
    }
    nodes.push({
      id,
      type: "branch",
      position: { x: depth * 268, y },
      data: {
        ...n,
        count: kids.length,
        active: id === selected,
        path: path.has(id),
        select: () => select(id),
        add,
      },
    });
    if (n.parent)
      edges.push({
        id: "e" + id,
        source: n.parent,
        target: id,
        style: {
          stroke: path.has(id) || n.parent === selected ? "#7440ed" : "#9265f6",
          strokeWidth: 1.45,
        },
      });
    return y;
  }
  layout("root", 0);
  const flow = useReactFlow(),
    box = useRef(),
    [size, setSize] = useState("");
  useEffect(() => {
    const obs = new ResizeObserver(([e]) =>
      setSize(e.contentRect.width + "-" + e.contentRect.height),
    );
    obs.observe(box.current);
    return () => obs.disconnect();
  }, []);
  const positions = JSON.stringify(nodes.map((n) => [n.id, n.position]));
  useEffect(() => {
    const t = setTimeout(() => {
      const target = nodes.find((n) => n.id === selected);
      const { clientWidth: w, clientHeight: h } = box.current;
      const width = Math.max(...nodes.map((n) => n.position.x)) + 184;
      const height = Math.max(...nodes.map((n) => n.position.y)) + 52;
      const z = Math.min(1.1, (w - 62) / width, (h - 100) / height);
      if (z < 0.72 && target)
        flow.setCenter(target.position.x + 92, target.position.y + 26, {
          zoom: 0.85,
          duration: 230,
        });
      else
        flow.setViewport(
          { x: (w - width * z) / 2, y: (h - height * z) * 0.43, zoom: z },
          { duration: 180 },
        );
    }, 60);
    return () => clearTimeout(t);
  }, [positions, size, focus]);
  return (
    <main ref={box}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        minZoom={0.05}
        maxZoom={2}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        deleteKeyCode={null}
        proOptions={{ hideAttribution: true }}
        fitView
      >
        <Background gap={20} size={1} color="#dcdcea" />
        <Controls />
      </ReactFlow>
    </main>
  );
}
export default function MapView(props) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}
