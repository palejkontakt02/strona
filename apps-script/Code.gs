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
  MAX_DLUGOSC: 2000,
  STREFA: 'Europe/Warsaw'
};

var NAGLOWKI = [
  'Data zgłoszenia',
  'Imię i nazwisko',
  'Telefon lub e-mail',
  'Cel treningu',
  'Poziom zaawansowania',
  'Forma współpracy',
  'Dodatkowe informacje',
  'Zgoda RODO',
  'Zgoda obejmuje dane o zdrowiu',
  'Status',
  'Moje notatki'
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

    var dane = {
      imie: tekst_(p.name),
      kontakt: tekst_(p.contact),
      cel: tekst_(p.cel_treningu),
      poziom: tekst_(p.poziom_zaawansowania),
      forma: tekst_(p.forma_wspolpracy),
      uwagi: tekst_(p.dodatkowe_informacje),
      zgoda: !!tekst_(p.zgoda_rodo)
    };

    if (!dane.imie || !dane.kontakt) return json_({ ok: false, error: 'brak-danych' });
    if (!dane.zgoda) return json_({ ok: false, error: 'brak-zgody' });
    if (!limitOk_()) return json_({ ok: false, error: 'limit' });

    var teraz = new Date();
    var zapisano = false;
    var wyslano = false;
    var linkArkusza = '';

    try {
      var sh = arkusz_();
      sh.appendRow([
        teraz,
        dane.imie,
        dane.kontakt,
        dane.cel,
        dane.poziom,
        dane.forma,
        dane.uwagi,
        'tak, ' + Utilities.formatDate(teraz, CONFIG.STREFA, 'dd.MM.yyyy HH:mm'),
        dane.uwagi ? 'tak (podano uwagi o zdrowiu / ograniczeniach)' : 'nie dotyczy',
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
    ['Telefon lub e-mail', d.kontakt],
    ['Cel treningu', d.cel],
    ['Poziom zaawansowania', d.poziom],
    ['Forma współpracy', d.forma],
    ['Dodatkowe informacje', d.uwagi || '—']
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
    subject: 'Nowe zgłoszenie: ' + d.imie,
    htmlBody: html,
    name: 'Formularz sebastianpalej.pl'
  };
  // „Odpowiedz” w Gmailu pisze od razu do klienta, jeśli podał adres e-mail
  if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(d.kontakt)) opcje.replyTo = d.kontakt;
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

/** Usuwa zgłoszenia starsze niż CONFIG.PRZECHOWYWANIE_MIESIECY miesięcy. Uruchamia się samo co miesiąc. */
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
      name: 'TEST — Jan Testowy',
      contact: CONFIG.EMAIL_DO,
      cel_treningu: 'Ogólna sprawność i zdrowie',
      poziom_zaawansowania: 'Początkujący/a',
      forma_wspolpracy: 'Online',
      dodatkowe_informacje: 'To jest test formularza — możesz usunąć ten wiersz.',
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
  return true;
}

function tekst_(v) {
  return String(v == null ? '' : v).trim().slice(0, CONFIG.MAX_DLUGOSC);
}

function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
