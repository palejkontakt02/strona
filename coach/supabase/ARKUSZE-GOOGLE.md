# Arkusze Google ↔ plany (automatyczna synchronizacja)

Każdy aktywny podopieczny z planem dostaje na Dysku Google trenera arkusz „Fitowa – Imię Nazwisko”:
zakładka na każdy plan (cały plan w jednej zakładce) oraz Monitoring. Arkusz jest prywatny (tylko konto trenera).

- Aplikacja → arkusz: po zmianie planu albo zapisanym treningu (kilka sekund), gdy panel trenera jest otwarty.
- Arkusz → aplikacja: co minutę i po powrocie do aplikacji. Same wchodzą dopisane i zmienione ćwiczenia w treningach,
  które są jeszcze przed podopiecznym (z „Cofnij” w powiadomieniu). Usunięcia (ćwiczenia, jednostki, tygodnia) i zmiany
  w treningach, które już się odbyły, czekają na pulpicie w karcie „Arkusze Google: do zatwierdzenia”.
- Zakładka biegowa i Monitoring są tylko do podglądu (zmiany biegania w aplikacji). Zielone kolumny (wykonanie)
  nie tworzą treningów w aplikacji.

## Jednorazowa konfiguracja (ok. 10 minut)

1. https://console.cloud.google.com → nowy projekt, np. „Fitowa”.
2. **Interfejsy API i usługi → Biblioteka**: włącz **Google Sheets API** i **Google Drive API**.
3. **Google Auth Platform** (ekran zgody OAuth):
   - Typ: **Zewnętrzny**, nazwa aplikacji „Fitowa”, e-mail pomocy i kontaktu dewelopera — Twój.
   - **Dostęp do danych → Dodaj zakresy**: `.../auth/drive.file`, `openid`, `.../auth/userinfo.email`
     (wszystkie są „niewrażliwe” — Google nie wymaga weryfikacji aplikacji).
   - **Odbiorcy → Opublikuj aplikację** (stan „W wersji produkcyjnej”). W stanie „Testowanie” Google
     wygasza dostęp po 7 dniach i trzeba by łączyć konto co tydzień.
4. **Klienci → Utwórz klienta**: typ **Aplikacja internetowa**, nazwa „Fitowa”,
   **Autoryzowane źródła JavaScript**: `https://sebastianpalej.pl`. Adresów przekierowania nie trzeba.
5. Skopiuj **Identyfikator klienta** i **Tajny klucz klienta**. W Supabase: **Edge Functions → Secrets**
   (albo Project Settings → Edge Functions) dodaj:
   - `GOOGLE_CLIENT_ID` = identyfikator klienta,
   - `GOOGLE_CLIENT_SECRET` = tajny klucz klienta (nikomu go nie wysyłaj, nie wklejaj do czatu ani repozytorium).
6. W aplikacji: **Ustawienia → Arkusze Google → Połącz z Arkuszami Google**, zaloguj się kontem Google,
   na którego Dysku mają być arkusze. Google może pokazać ostrzeżenie o niezweryfikowanej aplikacji —
   to Twoja własna aplikacja: „Zaawansowane → Przejdź do Fitowa”.

Uprawnienie `drive.file` pozwala aplikacji widzieć WYŁĄCZNIE arkusze, które sama utworzyła — nie cały Dysk.
Klucz dostępu Google jest zaszyfrowany w bazie (sekcja 37 w hardening.sql) i używa go tylko funkcja
Edge `google-sheets` (wdrożona z verify_jwt = true, tylko dla konta trenera).
