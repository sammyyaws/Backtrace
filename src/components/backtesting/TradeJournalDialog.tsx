"use client";

import { Modal } from "@/components/journal/ui";
import TradeJournal from "@/components/journal/TradeJournal";
import { useAppDispatch } from "@/store/hooks";
import { tradesChanged } from "@/store/slices/backtestSlice";

/** A backtest trade's journal (notes, screenshots, emotions, mistakes, review) in a dialog. */
export default function TradeJournalDialog({ tradeId, number, onClose }: { tradeId: string; number: number; onClose: () => void }) {
  const dispatch = useAppDispatch();
  return (
    <Modal title={`Trade #${number} journal`} onClose={onClose} wide>
      <TradeJournal tradeId={tradeId} onChanged={() => dispatch(tradesChanged())} />
    </Modal>
  );
}
