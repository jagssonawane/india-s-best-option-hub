/**
 * NSE equity / F&O trading holidays (weekdays only). BSE follows the same list.
 * 2025 and 2026 follow the exchange circulars; 2027 is PROVISIONAL (estimated
 * festival dates) and must be replaced once the exchange publishes its list.
 * verify: true
 */
export const NSE_HOLIDAYS = {
  2025: [
    "2025-02-26", // Mahashivratri
    "2025-03-14", // Holi
    "2025-03-31", // Id-ul-Fitr
    "2025-04-10", // Shri Mahavir Jayanti
    "2025-04-14", // Dr. Baba Saheb Ambedkar Jayanti
    "2025-04-18", // Good Friday
    "2025-05-01", // Maharashtra Day
    "2025-08-15", // Independence Day
    "2025-08-27", // Ganesh Chaturthi
    "2025-10-02", // Gandhi Jayanti / Dussehra
    "2025-10-21", // Diwali Laxmi Pujan (muhurat session only)
    "2025-10-22", // Diwali Balipratipada
    "2025-11-05", // Prakash Gurpurb Sri Guru Nanak Dev
    "2025-12-25", // Christmas
  ],
  2026: [
    "2026-01-15", // Municipal corporation elections (Maharashtra)
    "2026-01-26", // Republic Day
    "2026-03-03", // Holi
    "2026-03-26", // Shri Ram Navami
    "2026-03-31", // Shri Mahavir Jayanti
    "2026-04-03", // Good Friday
    "2026-04-14", // Dr. Baba Saheb Ambedkar Jayanti
    "2026-05-01", // Maharashtra Day
    "2026-05-28", // Bakri Id
    "2026-06-26", // Muharram
    "2026-09-14", // Ganesh Chaturthi
    "2026-10-02", // Mahatma Gandhi Jayanti
    "2026-10-20", // Dussehra
    "2026-11-10", // Diwali Balipratipada
    "2026-11-24", // Prakash Gurpurb Sri Guru Nanak Dev
    "2026-12-25", // Christmas
  ],
  2027: [
    // PROVISIONAL — estimated, not from an exchange circular
    "2027-01-26",
    "2027-03-10",
    "2027-03-22",
    "2027-03-26",
    "2027-04-14",
    "2027-04-15",
    "2027-05-17",
    "2027-06-15",
    "2027-10-29",
  ],
};
