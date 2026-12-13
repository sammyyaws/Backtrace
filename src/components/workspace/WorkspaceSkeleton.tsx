/** Static placeholder with the workspace's layout, shown while the app streams in. */
export default function WorkspaceSkeleton() {
  return (
    <div className="dark flex h-dvh flex-col bg-canvas">
      <div className="h-11 border-b border-line bg-panel" />
      <div className="flex flex-1">
        <div className="w-11 border-r border-line bg-panel max-md:hidden" />
        <div className="flex flex-1 items-center justify-center text-sm text-muted">Loading workspace…</div>
        <div className="w-72 border-l border-line bg-panel max-md:hidden" />
      </div>
    </div>
  );
}
