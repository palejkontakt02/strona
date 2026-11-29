# Formularz kontaktowy: Gmail + arkusz Google

Skrypt `Code.gs` odbiera zgłoszenia z formularza na stronie, zapisuje je w arkuszu Google i wysyła maila
na `kontakt@sebastianpalej.com`. Co miesiąc sam usuwa zgłoszenia starsze niż 12 miesięcy.

## Wdrożenie (raz, ok. 5 minut)

Zaloguj się na konto Google, na którym ma być arkusz i z którego mają wychodzić maile (`kontakt@sebastianpalej.com`).

1. Wejdź na https://script.google.com i kliknij **Nowy projekt**.
2. Usuń domyślny kod, wklej całą zawartość `Code.gs`, zapisz (Ctrl+S). Nazwij projekt np. „Formularz sebastianpalej.pl”.
3. Z listy funkcji u góry wybierz **`testuj`** i kliknij **Uruchom**. Google poprosi o uprawnienia
   (Gmail, Arkusze, Dysk) — zatwierdź. (Przy ostrzeżeniu „aplikacja niezweryfikowana”: Zaawansowane → Otwórz.)
   Po chwili powinieneś dostać maila „Nowe zgłoszenie: TEST — Jan Testowy” i zobaczyć arkusz
   „Zgłoszenia ze strony sebastianpalej.pl” na swoim Dysku. Wiersz testowy możesz usunąć.
4. Wybierz funkcję **`wlaczAutomatyczneCzyszczenie`** i kliknij **Uruchom** (raz) — włącza miesięczne usuwanie starych zgłoszeń.
5. **Wdróż → Nowe wdrożenie** → ikona koła zębatego → typ **Aplikacja internetowa**:
   - Opis: dowolny,
   - Wykonuj jako: **Ja**,
   - Kto ma dostęp: **Wszyscy**.
   Kliknij **Wdróż** i skopiuj **adres aplikacji internetowej** (kończy się na `/exec`).
6. Wklej ten adres do `script.js`, do zmiennej `FORM_ENDPOINT` (albo podaj go Claude'owi).

## Po zmianie kodu skryptu

Zapisz i zrób **Wdróż → Zarządzaj wdrożeniami → edytuj (ołówek) → Wersja: Nowa → Wdróż**. Adres zostaje ten sam.

## Zasady

- Arkusz zawiera dane osobowe klientów (imię, telefon, e-mail), więc **nie udostępniaj go nikomu** i włącz weryfikację dwuetapową na koncie.
- Okres przechowywania ustawia `CONFIG.PRZECHOWYWANIE_MIESIECY` — musi zgadzać się z Polityką Prywatności.
- Maile ze zgłoszeniami zostają w Gmailu; usuwaj je ręcznie albo ustaw filtr automatycznego usuwania po 12 miesiącach.
- Limit: 50 zgłoszeń na dobę (`CONFIG.LIMIT_DZIENNY`), reszta jest odrzucana — ochrona przed spamem.
