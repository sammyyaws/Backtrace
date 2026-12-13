/** Static placeholder with the workspace's layout, shown while the app streams in. */
export default function WorkspaceSkeleton() {
  return (
    <div className="flex h-dvh flex-col bg-[#0b0e14]">
      <div className="h-11 border-b border-slate-800 bg-[#131722]" />
      <div className="flex flex-1">
        <div className="w-11 border-r border-slate-800 bg-[#131722]" />
        <div className="flex flex-1 items-center justify-center text-sm text-slate-500">Loading workspace…</div>
        <div className="w-72 border-l border-slate-800 bg-[#131722]" />
      </div>
    </div>
  );
}
