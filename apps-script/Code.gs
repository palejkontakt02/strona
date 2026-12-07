/**
 * Formularz kontaktowy sebastianpalej.pl -> e-mail (Gmail) + arkusz Google.
 *
 * Wklej ten plik do projektu na script.google.com (konto: kontakt@sebastianpalej.com),
 * kroki wdrożenia są w README.md w tym folderze.
 *
 * Co robi:
 *  - przyjmuje zgłoszenie z formularza (doPost),
 *  - zapisuje je w arkuszu „Zgłoszenia ze strony sebastianpalej.pl” (tworzy go sam przy pierwszym zgłoszeniu),
 *  - wysyła e-mail na adres z CONFIG.EMAIL_DO; „Odpowiedz” trafia do osoby z formularza, jeśli podała e-mail,
 *  - co miesiąc usuwa z arkusza zgłoszenia starsze niż CONFIG.PRZECHOWYWANIE_MIESIECY miesięcy.
 */

var CONFIG = {
  EMAIL_DO: 'kontakt@sebastianpalej.com',
  NAZWA_ARKUSZA: 'Zgłoszenia ze strony sebastianpalej.pl',
  ZAKLADKA: 'Zgłoszenia',
  /** Musi zgadzać się z okresem przechowywania w Polityce Prywatności. */
  PRZECHOWYWANIE_MIESIECY: 12,
  /** Ochrona przed zalaniem skrzynki przez boty: tyle zgłoszeń na dobę. */
  LIMIT_DZIENNY: 50,
  /** Ten sam telefon albo e-mail: najwyżej tyle zgłoszeń na dobę (bot nie zablokuje innych klientów). */
  LIMIT_NA_KONTAKT: 3,
  MAX_DLUGOSC: 2000,
  /** Pola krótkie (imię, telefon, e-mail, wybory z list). */
  MAX_KROTKIE: 120,
  STREFA: 'Europe/Warsaw'
};

var NAGLOWKI = [
  'Data zgłoszenia',
  'Imię i nazwisko',
  'Telefon',
  'E-mail',
  'Cel treningu',
  'Poziom zaawansowania',
  'Forma współpracy',
  'Zgoda RODO',
  'Status',
  'Moje notatki',
  'Skontaktowałem się?'
];

function doGet() {
  return json_({ ok: true, info: 'Formularz działa.' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var p = (e && e.parameter) || {};

    // pole-pułapka: ludzie go nie widzą, boty wypełniają — udajemy sukces i nic nie zapisujemy
    if (tekst_(p._honey)) return json_({ ok: true });

    // telefon i e-mail osobno; stary formularz wysyłał jedno pole „contact” — nadal je rozumiemy
    var email = tekst_(p.email);
    var telefon = tekst_(p.telefon);
    var stary = tekst_(p.contact);
    if (!email && !telefon && stary) {
      if (stary.indexOf('@') !== -1) email = stary; else telefon = stary;
    }

    var dane = {
      imie: krotki_(p.name),
      telefon: krotki_(telefon),
      email: krotki_(email),
      cel: krotki_(p.cel_treningu),
      poziom: krotki_(p.poziom_zaawansowania),
      forma: krotki_(p.forma_wspolpracy),
      // checkbox wysyła „on”; inne wartości (np. „nie”) to brak zgody
      zgoda: /^(on|tak|true|1)$/i.test(tekst_(p.zgoda_rodo))
    };

    if (!dane.imie || (!dane.telefon && !dane.email)) return json_({ ok: false, error: 'brak-danych' });
    if (dane.email && !emailOk_(dane.email)) return json_({ ok: false, error: 'zly-email' });
    if (dane.telefon && dane.telefon.replace(/\D/g, '').length < 7) return json_({ ok: false, error: 'zly-telefon' });
    if (!dane.zgoda) return json_({ ok: false, error: 'brak-zgody' });
    if (!limitKontaktuOk_(dane.email || dane.telefon)) return json_({ ok: false, error: 'limit' });
    if (!limitOk_()) return json_({ ok: false, error: 'limit' });

    var teraz = new Date();
    var zapisano = false;
    var wyslano = false;
    var linkArkusza = '';

    try {
      var sh = arkusz_();
      dopiszWiersz_(sh, [
        teraz,
        dane.imie,
        dane.telefon,
        dane.email,
        dane.cel,
        dane.poziom,
        dane.forma,
        'tak, ' + Utilities.formatDate(teraz, CONFIG.STREFA, 'dd.MM.yyyy HH:mm'),
        'nowe',
        ''
      ]);
      linkArkusza = sh.getParent().getUrl();
      zapisano = true;
    } catch (err) {
      console.error('Zapis do arkusza nie powiódł się: ' + err);
    }

    try {
      wyslijMaila_(dane, teraz, linkArkusza);
      wyslano = true;
    } catch (err) {
      console.error('Wysyłka maila nie powiodła się: ' + err);
    }

    // sukces, jeśli zgłoszenie gdziekolwiek dotarło
    return json_({ ok: zapisano || wyslano });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'blad' });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/* ---------- e-mail ---------- */

function wyslijMaila_(d, kiedy, linkArkusza) {
  var wiersze = [
    ['Imię i nazwisko', d.imie],
    ['Telefon', d.telefon || '—'],
    ['E-mail', d.email || '—'],
    ['Cel treningu', d.cel || 'nie wybrano'],
    ['Poziom zaawansowania', d.poziom],
    ['Forma współpracy', d.forma]
  ];
  var html =
    '<p>Nowe zgłoszenie ze strony sebastianpalej.pl (' + Utilities.formatDate(kiedy, CONFIG.STREFA, 'dd.MM.yyyy HH:mm') + '):</p>' +
    '<table cellpadding="6" style="border-collapse:collapse">' +
    wiersze.map(function (w) {
      return '<tr><td style="border:1px solid #ddd"><b>' + esc_(w[0]) + '</b></td><td style="border:1px solid #ddd">' + esc_(w[1]).replace(/\n/g, '<br>') + '</td></tr>';
    }).join('') +
    '</table>' +
    '<p style="color:#666;font-size:12px">Zgoda RODO zaznaczona. ' +
    (linkArkusza ? '<a href="' + esc_(linkArkusza) + '">Arkusz ze zgłoszeniami</a>.' : '') + '</p>';

  var opcje = {
    to: CONFIG.EMAIL_DO,
    subject: 'Nowe zgłoszenie: ' + d.imie.replace(/[\r\n]+/g, ' '),
    htmlBody: html,
    name: 'Formularz sebastianpalej.pl'
  };
  // „Odpowiedz” w Gmailu pisze od razu do klienta, jeśli podał adres e-mail
  if (d.email && emailOk_(d.email)) opcje.replyTo = d.email;
  MailApp.sendEmail(opcje);
}

/* ---------- arkusz ---------- */

function arkusz_() {
  var props = PropertiesService.getScriptProperties();
  var ss = null;
  var id = props.getProperty('SHEET_ID');
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (err) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create(CONFIG.NAZWA_ARKUSZA);
    props.setProperty('SHEET_ID', ss.getId());
  }
  var sh = ss.getSheetByName(CONFIG.ZAKLADKA);
  if (!sh) {
    sh = ss.getSheets()[0];
    sh.setName(CONFIG.ZAKLADKA);
    sh.appendRow(NAGLOWKI);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, NAGLOWKI.length).setFontWeight('bold');
    // kolumny tekstowe jako zwykły tekst — wpis zaczynający się od „=” nie zostanie wykonany jako formuła
    sh.getRange(1, 2, sh.getMaxRows(), NAGLOWKI.length - 1).setNumberFormat('@');
    sh.getRange(2, 1, sh.getMaxRows() - 1, 1).setNumberFormat('dd.MM.yyyy HH:mm');
  }
  return sh;
}

/**
 * Wstawia wiersz pod ostatnim zgłoszeniem (ostatni niepusty wiersz w kolumnie A).
 * appendRow nie nadaje się: pola wyboru w ostatniej kolumnie wypełniają arkusz do dołu,
 * więc appendRow dopisywałby zgłoszenia dopiero pod nimi.
 */
function dopiszWiersz_(sh, wiersz) {
  var daty = sh.getRange(1, 1, sh.getMaxRows(), 1).getValues();
  var ostatni = 1;
  for (var i = daty.length - 1; i >= 1; i--) {
    if (daty[i][0] !== '' && daty[i][0] != null) { ostatni = i + 1; break; }
  }
  if (ostatni + 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 1);
  // kolumny tekstowe jako zwykły tekst: numer zaczynający się od „+” albo wpis od „=” nie zostanie wzięty za formułę
  sh.getRange(ostatni + 1, 2, 1, wiersz.length - 1).setNumberFormat('@');
  sh.getRange(ostatni + 1, 1, 1, wiersz.length).setValues([wiersz]);
}

/**
 * Usuwa zgłoszenia starsze niż CONFIG.PRZECHOWYWANIE_MIESIECY miesięcy: wiersze arkusza i maile z powiadomieniami
 * (maile trafiają do Kosza, Gmail kasuje je na stałe po 30 dniach). Uruchamia się samo co miesiąc.
 */
function usunStareZgloszenia() {
  var sh = arkusz_();
  var ostatni = sh.getLastRow();
  if (ostatni < 2) return;
  var granica = new Date();
  granica.setMonth(granica.getMonth() - CONFIG.PRZECHOWYWANIE_MIESIECY);
  var daty = sh.getRange(2, 1, ostatni - 1, 1).getValues();
  var usuniete = 0;
  for (var i = daty.length - 1; i >= 0; i--) {
    var d = daty[i][0];
    if (d instanceof Date && d < granica) {
      sh.deleteRow(i + 2);
      usuniete++;
    }
  }
  console.log('Usunięto zgłoszeń: ' + usuniete);
  try {
    var watki = GmailApp.search('subject:"Nowe zgłoszenie" from:me older_than:' + CONFIG.PRZECHOWYWANIE_MIESIECY + 'm', 0, 100);
    watki.forEach(function (w) { w.moveToTrash(); });
    console.log('Maile do Kosza: ' + watki.length);
  } catch (err) {
    console.error('Czyszczenie maili nie powiodło się: ' + err);
  }
}

/** Uruchom raz ręcznie: włącza miesięczne czyszczenie (1. dnia miesiąca ok. 3:00). */
function wlaczAutomatyczneCzyszczenie() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'usunStareZgloszenia') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('usunStareZgloszenia').timeBased().onMonthDay(1).atHour(3).create();
}

/* ---------- pomocnicze ---------- */

/** Uruchom raz ręcznie: zatwierdzasz uprawnienia i sprawdzasz, czy dociera mail i wiersz w arkuszu. */
function testuj() {
  var wynik = doPost({
    parameter: {
      name: 'TEST — Jan Testowy (możesz usunąć ten wiersz)',
      telefon: '500 100 200',
      email: CONFIG.EMAIL_DO,
      cel_treningu: 'Ogólna sprawność i zdrowie',
      poziom_zaawansowania: 'Początkujący/a',
      forma_wspolpracy: 'Online',
      zgoda_rodo: 'on'
    }
  });
  console.log(wynik.getContent());
}

function limitOk_() {
  var props = PropertiesService.getScriptProperties();
  var dzis = Utilities.formatDate(new Date(), CONFIG.STREFA, 'yyyy-MM-dd');
  var licznik = props.getProperty('LICZNIK_DZIEN') === dzis ? parseInt(props.getProperty('LICZNIK') || '0', 10) : 0;
  if (licznik >= CONFIG.LIMIT_DZIENNY) return false;
  props.setProperties({ LICZNIK_DZIEN: dzis, LICZNIK: String(licznik + 1) });
  // raz na dobę: mail, że limit się wyczerpał (ktoś zalewa formularz, prawdziwe zgłoszenia mogą nie dochodzić)
  if (licznik + 1 === CONFIG.LIMIT_DZIENNY) {
    try {
      MailApp.sendEmail(CONFIG.EMAIL_DO, 'Formularz: dzienny limit zgłoszeń wyczerpany',
        'Dziś przyszło ' + CONFIG.LIMIT_DZIENNY + ' zgłoszeń, kolejne do północy będą odrzucane. Sprawdź arkusz, czy to nie spam.');
    } catch (err) { console.error(err); }
  }
  return true;
}

/** Ten sam kontakt (e-mail albo telefon) najwyżej CONFIG.LIMIT_NA_KONTAKT razy na dobę. */
function limitKontaktuOk_(kontakt) {
  var klucz = String(kontakt || '').toLowerCase().replace(/[^a-z0-9@.]/g, '');
  if (!klucz) return true;
  var cache = CacheService.getScriptCache();
  var id = 'k_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, klucz)).slice(0, 40);
  var ile = parseInt(cache.get(id) || '0', 10);
  if (ile >= CONFIG.LIMIT_NA_KONTAKT) return false;
  cache.put(id, String(ile + 1), 21600);
  return true;
}

/** Jedna linia, bez znaków sterujących, przycięta do CONFIG.MAX_KROTKIE. */
function krotki_(v) {
  return tekst_(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, CONFIG.MAX_KROTKIE).trim();
}

function tekst_(v) {
  return String(v == null ? '' : v).trim().slice(0, CONFIG.MAX_DLUGOSC);
}

function emailOk_(s) {
  return /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(s);
}

function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
