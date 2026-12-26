export type ForexSession = "open" | "weekend" | "holiday";
export declare function forexSession(ms: number): ForexSession;
/** The next full hour at which forex opens or closes. */
export declare function nextForexChange(ms: number): number;
