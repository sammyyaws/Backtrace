import { openSession } from "@/lib/api/backtesting";
import type { AppDispatch } from "@/store/store";
import { setInstrument, setTimeframe } from "@/store/slices/chartSlice";
import { REPLAY_SPEEDS, sessionOpened, setReplaySpeed, type ReplaySpeed } from "@/store/slices/replaySlice";

/** Opens a backtesting session on the chart: its first symbol and timeframe, its speed, its clock. */
export async function openBacktestSession(dispatch: AppDispatch, id: string) {
  const fresh = await openSession(id);
  const first = fresh.symbols[0];
  const speed = Number(fresh.speed);
  if ((REPLAY_SPEEDS as readonly number[]).includes(speed)) dispatch(setReplaySpeed(speed as ReplaySpeed));
  dispatch(setInstrument(first.instrumentId));
  dispatch(setTimeframe(first.timeframe));
  dispatch(
    sessionOpened({
      session: { id: fresh.id, name: fresh.name, startTime: fresh.startTime, endTime: fresh.endTime, step: fresh.step, symbols: fresh.symbols },
      clock: fresh.currentTime,
    }),
  );
  return fresh;
}
