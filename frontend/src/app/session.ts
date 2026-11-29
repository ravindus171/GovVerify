import { createContext, useContext } from "react";
import type {
  InvestigationInput,
  InvestigationSession,
} from "../domain/models";
export type TemporarySession = {
  initial: InvestigationSession;
  input: InvestigationInput;
  cache: { current: InvestigationSession };
};
export const SessionContext = createContext<{
  active: TemporarySession | null;
  setActive: (value: TemporarySession | null) => void;
}>({ active: null, setActive: () => {} });
export const useSession = () => useContext(SessionContext);
