// Datenschutz und Nutzungsbedingungen als Pop-up. Wird von login.html und
// registrieren.html eingebunden; Links tragen data-recht="datenschutz" bzw. "agb".
const TEXTE = {
  datenschutz: {
    titel: 'Datenschutz',
    stand: 'Kurz und in Klartext · Stand 25. November 2026',
    inhalt: `
      <div class="kasten">Kostbar ist eine private App für einen festen Freundeskreis.
        Keine Werbung, kein Tracking, keine Analyse-Dienste, kein Verkauf von Daten.
        Konten entstehen nur über eine persönliche Einladung.</div>
      <h3>Wer verantwortlich ist</h3>
      {{IMPRESSUM}}
      <h3>Welche Daten gespeichert werden</h3>
      <ul>
        <li><b>Konto:</b> Name, E-Mail-Adresse, Passwort nur als Hash, bei Google-Anmeldung die Google-Kennung.</li>
        <li><b>Profil:</b> Körperdaten und Ziele, die du selbst einträgst — Größe, Gewicht, Alter, Ziel, Allergien, Vorlieben.</li>
        <li><b>Tagebuch:</b> Mahlzeiten, Blutzucker, Gewicht, Schritte, Notizen, Medikamente und Fastenzeiten.</li>
        <li><b>Medien:</b> Fotos, die du in der App aufnimmst oder an den Chat schickst.</li>
        <li><b>KI-Chat:</b> deine Nachrichten und die Antworten.</li>
      </ul>
      <h3>Wo die Daten liegen</h3>
      <p>Alles liegt auf einem eigenen Server beim Betreiber, nicht bei einem Cloud-Anbieter.
        Jedes Konto hat einen eigenen Ordner und eine eigene Datenbank; niemand sieht die Daten
        eines anderen Kontos. Sicherungen bleiben auf demselben Server.</p>
      <h3>Cloudflare</h3>
      <p>Die Seite läuft über Cloudflare (DNS und Schutz vor Angriffen). Cloudflare sieht dabei
        deine IP-Adresse und die technischen Angaben, die dein Browser bei jedem Seitenaufruf
        mitschickt. Das ist für die Erreichbarkeit nötig und wird nicht mit deinem Konto
        verknüpft und nicht für Werbung genutzt.</p>
      <h3>Produkte von anderen Webseiten</h3>
      <p>Produktdaten und Produktbilder stammen aus der offenen Datenbank von
        <b>Open Food Facts</b>. Bei der Produktsuche fragt der Server dort an; die Bilder lädt
        dein Browser direkt von deren Servern — dabei wird deine IP-Adresse an Open Food Facts
        übertragen. Was du zu einem Produkt einträgst, bleibt beim Betreiber.</p>
      <h3>Rezepte von anderen Webseiten</h3>
      <p>Einige Rezepte stammen von Rezeptseiten aus dem Netz. Sie werden einmal von dort
        geholt und liegen danach auf dem Server des Betreibers; beim Anzeigen wird nichts mehr an die
        fremde Seite geschickt. Fremde Bilder tragen ihre Quelle in der App.</p>
      <h3>Künstliche Intelligenz</h3>
      <p>Chat und Foto-Erkennung laufen über ein Sprachmodell bei einem Modellanbieter. Dabei
        werden deine Chatnachrichten und — wenn du eins schickst — das Foto übertragen, also
        auch Etikettenfotos aus der Produkterfassung. Ohne diese Übertragung kann die KI nicht
        antworten. Alles andere bleibt auf dem Server des Betreibers.</p>
      <h3>Anmeldung mit Google</h3>
      <p>Nutzt du „Mit Google anmelden“, übermittelt Google deine E-Mail-Adresse und eine
        Kennung an Kostbar. Damit wird nur ein <b>bereits eingeladenes</b> Konto geöffnet —
        eine Anmeldung legt nie ein neues Konto an.</p>
      <h3>Wie lange</h3>
      <p>Bis du dein Konto löschst. Danach gehen Konto, Profil, Tagebuch und Medien mit weg.
        Sicherungen werden überschrieben, sobald die nächste ansteht.</p>
      <h3>Deine Rechte</h3>
      <p>Auskunft, Berichtigung, Löschung und eine Kopie deiner Daten bekommst du formlos über
        die Adresse oben. Ein kurzer Satz genügt, du musst nichts begründen.</p>
      <h3>Cookies</h3>
      <p>Es gibt nur zwei technisch nötige Cookies: eines für den Zugang zur Seite und eines
        für dein Konto. Beide sind signiert, laufen nach 30 Tagen ab und dienen keinem Tracking.</p>
    `,
  },
  agb: {
    titel: 'Nutzungsbedingungen',
    stand: 'Für die private Nutzung unter Freunden · Stand 25. November 2026',
    inhalt: `
      <div class="kasten">Das hier ist kein Vertrag mit einem Unternehmen, sondern die
        Hausordnung für eine private App. Sie steht da, damit klar ist, woran wir sind.</div>
      <h3>Was Kostbar ist</h3>
      <p>Kostbar ist eine private Kalorien- und Gesundheits-App, die der Betreiber für sich und seinen
        Freundeskreis betreibt. Sie wird nicht verkauft, nicht beworben und nicht gewerblich
        angeboten. Es gibt keinen Anspruch auf Vollständigkeit oder ständige Verfügbarkeit.</p>
      <h3>Konto</h3>
      <ul>
        <li>Ein Konto entsteht nur über eine persönliche Einladung. Weitergabe des Links bitte nicht.</li>
        <li>Ein Konto pro Person. Zugangsdaten gehören dir, gib sie niemandem weiter.</li>
        <li>Du kannst dein Konto jederzeit löschen lassen; damit sind die Daten weg.</li>
      </ul>
      <h3>Keine medizinische Beratung</h3>
      <p>Nährwerte, Schätzungen aus Fotos und die Vorschläge der KI sind Näherungen. Sie
        ersetzen keine ärztliche oder ernährungsberatende Auskunft. Bei Diabetes, Allergien
        oder Medikamenten gilt immer das, was dein Arzt sagt — nicht die App, nicht die KI.</p>
      <h3>Verfügbarkeit</h3>
      <p>Die App läuft auf einem Server zu Hause. Sie kann ausfallen, während jemand etwas
        anderes am Server macht, oder kurz nach einem Update. Bitte trage nichts ein, was nur
        dort und nirgends sonst existiert.</p>
      <h3>Inhalte und Fotos</h3>
      <p>Lade nur Bilder hoch, die dir gehören oder die du verwenden darfst. Alles, was du
        einträgst, bleibt in deinem Konto.</p>
      <h3>Fair bleiben</h3>
      <p>Keine Lasttests, keine Versuche, an fremde Konten zu kommen, keine automatisierten
        Massenanfragen an die KI. Das Limit für Chat-Nachrichten gilt für alle.</p>
      <h3>Änderungen</h3>
      <p>Wenn sich etwas ändert, steht es hier mit neuem Datum. Große Änderungen werden im
        Chat angekündigt, bevor sie gelten.</p>
    `,
  },
};

// Impressum: Name und Kontakt kommen vom Server (/impressum.js aus der .env), sonst Platzhalter.
const impressum = window.__KOSTBAR_IMPRESSUM ?? { name: 'der Betreiber', mail: 'betreiber@example.org', platzhalter: true };
const esc = (wert) => String(wert).replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[z]);
const impressumHtml = impressum.platzhalter
  ? `<p>Verantwortlich für diese Installation ist der Betreiber. Kontakt für alle Fragen und Wünsche:
        <a href="mailto:${esc(impressum.mail)}">${esc(impressum.mail)}</a> —
        <i>diese Angaben vor dem Betrieb durch eigene ersetzen</i>.</p>`
  : `<p>Verantwortlich für diese Installation ist ${esc(impressum.name)}. Kontakt für alle Fragen und Wünsche:
        <a href="mailto:${esc(impressum.mail)}">${esc(impressum.mail)}</a>.</p>`;
TEXTE.datenschutz.inhalt = TEXTE.datenschutz.inhalt.replace('{{IMPRESSUM}}', impressumHtml);

function baue(art) {
  const daten = TEXTE[art];
  if (!daten) return null;
  const dlg = document.createElement('dialog');
  dlg.className = 'recht-dlg';
  dlg.innerHTML = `
    <div class="recht-kopf"><h2></h2><p></p></div>
    <div class="recht-text"></div>
    <div class="recht-fuss"><button type="button" data-zu>Schließen</button></div>`;
  dlg.querySelector('h2').textContent = daten.titel;
  dlg.querySelector('.recht-kopf p').textContent = daten.stand;
  dlg.querySelector('.recht-text').innerHTML = daten.inhalt;
  dlg.querySelector('[data-zu]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    dlg.remove();
    if (!dlg.dataset.ohneHistory) {
      window.__kostbarRechtRueckkehr = true;
      history.back();
    }
  }, { once: true });
  return dlg;
}

function oeffne(art) {
  document.querySelectorAll('dialog.recht-dlg').forEach(d => d.remove());
  const dlg = baue(art);
  if (!dlg) return;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('.recht-text').scrollTop = 0;
  history.pushState({ recht: art, tiefe: (Number(history.state?.tiefe) || 0) + 1 }, '');
}

// Zurück-Taste: obersten Rechtstext schließen, ohne die Seite zu verlassen.
window.addEventListener('popstate', (ereignis) => {
  const offen = document.querySelector('dialog.recht-dlg[open]');
  if (offen) {
    ereignis.__kostbarRecht = true;
    offen.dataset.ohneHistory = '1';
    offen.close();
  }
});

document.addEventListener('click', (e) => {
  const link = e.target.closest('[data-recht]');
  if (!link) return;
  e.preventDefault();
  oeffne(link.dataset.recht);
});

window.KostbarRecht = { oeffne };
