/* „Zobacz cały piątek”: przejście do konkretnego dnia w Kalendarzu (odbiera go CalendarView przy otwarciu). */
let wanted: string | null = null;
export const openCalendarDay = (date: string) => void (wanted = date);
export const wantedCalendarDay = () => wanted;
export const clearCalendarDay = () => void (wanted = null);
