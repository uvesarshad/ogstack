// German catalogue. Typed against the English keys: a missing or extra key is a
// type error, and the parity test checks placeholders and empty values.
// Style: neutral and short (infinitive or impersonal), no direct address. Product names
// (ogstack, Claude Code, Codex, Gemini CLI, Obsidian) stay as they are. See docs/ui/i18n.md.

import type { MessageKey } from "./en";
import { NOTE_DE } from "./note-de";

export const de: Record<MessageKey, string> = {
  // ── Shared ──────────────────────────────────────────────────────
  "common.cancel": "Abbrechen",
  "common.testing": "Wird getestet…",
  "common.openSettings": "Einstellungen öffnen",

  // ── Welcome modal ───────────────────────────────────────────────
  "welcome.hotkeyNotSet": "nicht belegt — unter Einstellungen → Tastenkombinationen festlegen",
  "welcome.title": "Willkommen bei ogstack",
  "welcome.subtitle":
    "KI-Skills für Obsidian, die den ganzen Tresor kennen. Verlinkte Notizen werden automatisch zum Kontext.",
  "welcome.gettingStarted.heading": "Erste Schritte",
  "welcome.gettingStarted.provider":
    "Einstellungen → ogstack öffnen, einen Anbieter wählen und den API-Schlüssel einfügen. Ollama braucht keinen Schlüssel. Ein CLI-Anbieter (Claude Code, Codex, Gemini) nutzt das bereits installierte Programm und dessen eigene Anmeldung: dort auf „Prüfen“ klicken, um zu sehen, ob es bereit ist.",
  "welcome.gettingStarted.bar":
    "Eine beliebige Notiz öffnen und den Befehl „ogstack: Show AI bar“ ausführen (Tastenkombination: {hotkey}; änderbar unter Einstellungen → Tastenkombinationen).",
  "welcome.gettingStarted.skill": "/ eingeben, um einen Skill zu wählen, oder einfach frei etwas fragen.",
  "welcome.skills.heading": "Skills",
  "welcome.skills.builtin": "Eingebaute Skills: /research, /plan, /campaign, /outline und /review.",
  "welcome.skills.palette":
    "In der Befehlspalette erscheinen Skills als „ogstack: gs: <name>“. Mit gs: lassen sie sich auflisten.",
  "welcome.skills.install": "Optional: mit der Schaltfläche unten einen festen Satz Community-gstack-Skills installieren.",
  "welcome.sidebar.heading": "Chat-Seitenleiste",
  "welcome.sidebar.open": "Auf das Zauberstab-Symbol in der linken Leiste klicken, um das Chat-Fenster zu öffnen.",
  "welcome.sidebar.mention": "@ eingeben, um eine bestimmte Notiz zu erwähnen und ihren Inhalt in den Kontext zu holen.",
  "welcome.sidebar.history": "Der Chatverlauf wird pro Notiz gespeichert — jederzeit weitermachen.",
  "welcome.custom.heading": "Eigene Skills",
  "welcome.custom.drop":
    "Eine SKILL.md-Datei in _agent/skill-name/ im Tresor ablegen (oder die flache Form _agent/skill-name.md nutzen).",
  "welcome.custom.live": "Sie wird innerhalb von 2 Sekunden als Befehl registriert — kein Neustart nötig.",
  "welcome.custom.import": "Oder Skills über den Befehl „ogstack: Import skill from GitHub“ aus einem GitHub-Repo importieren.",
  "welcome.installSkills": "gstack-Skills installieren (optional)",
  "welcome.getStarted": "Los geht’s",

  // ── Install gstack skills confirmation ──────────────────────────
  "install.title": "gstack-Skills installieren?",
  "install.body":
    "Lädt {count} Skill-Datei(en) von {source} nach {folder}/ herunter. Skills sind Prompts von Dritten: vor dem Ausführen lesen. Skills, die Agent-Werkzeuge aktivieren, können auf den Tresor zugreifen.",
  "install.skipped.one": "{count} Eintrag wurde ausgelassen (zu groß oder über dem Limit).",
  "install.skipped.other": "{count} Einträge wurden ausgelassen (zu groß oder über dem Limit).",
  "install.confirm": "Installieren",

  // ── Cloud disclosure ────────────────────────────────────────────
  "disclosure.title": "Notizen werden an einen Cloud-Anbieter gesendet",
  "disclosure.cli.body":
    "Für eine Antwort gibt ogstack den Text der offenen Notiz, der verlinkten Notizen und kurze Vorschauen für die Sortierung an die auf diesem Rechner installierte {label} weiter. Die CLI sendet sie mit dem Konto, bei dem sie angemeldet ist, an {vendor}. Das verlässt den Rechner; die eigenen Bedingungen und Nutzungslimits der CLI gelten.",
  "disclosure.cli.ollama": "Ollama sendet keine Notizen an einen Cloud-Dienst.",
  "disclosure.cli.privacyClaude":
    "Notizen in ausgeschlossenen Ordnern sendet ogstack nie, und Claude Code darf sie auch selbst nicht lesen. Die Privat-Markierung pro Notiz lässt sich innerhalb der CLI nicht durchsetzen.",
  "disclosure.cli.privacyCodex":
    "Notizen in ausgeschlossenen Ordnern sendet ogstack nie, aber {label} hat eigene Dateiwerkzeuge: ogstack kann nicht verhindern, dass sie jede Datei im Tresor liest (Codex kann auch außerhalb lesen).",
  "disclosure.cli.privacyOther":
    "Notizen in ausgeschlossenen Ordnern sendet ogstack nie, aber {label} hat eigene Dateiwerkzeuge: ogstack kann nicht verhindern, dass sie jede Datei im Tresor liest.",
  "disclosure.api.body":
    "Für eine Antwort sendet ogstack den Text der offenen Notiz, der verlinkten Notizen und kurze Vorschauen für die Sortierung mit dem eigenen API-Schlüssel an {vendor}. Das verlässt den Rechner.",
  "disclosure.api.privacy":
    "Notizen in ausgeschlossenen Ordnern oder mit Privat-Markierung im Frontmatter werden nie gesendet. Beides lässt sich unter Einstellungen → ogstack → Privacy festlegen. Ollama nutzt diese Cloud-APIs nicht.",
  "disclosure.continue": "Verstanden, weiter",

  // ── Sidebar first-run checklist ─────────────────────────────────
  "onboarding.region": "Erste Schritte",
  "onboarding.title": "Erste Schritte mit ogstack",
  "onboarding.progress": "{done} von {total} erledigt",
  "onboarding.markDone": "Erledigt",
  "onboarding.markTodo": "Noch nicht erledigt",
  "onboarding.buttonLabel": "{action}: {title}",
  "onboarding.cli.title": "CLI installieren und anmelden",
  "onboarding.cli.checking": "Es wird geprüft, ob die CLI installiert und angemeldet ist…",
  "onboarding.cli.installed": "Installiert.",
  "onboarding.cli.installedVersion": "Installiert ({version}).",
  "onboarding.cli.billingApiKey": "Achtung: Diese CLI rechnet über einen API-Schlüssel ab, nicht über ein Abo.",
  "onboarding.api.title": "API-Schlüssel hinzufügen oder lokalen Anbieter wählen",
  "onboarding.api.hint":
    "In den Plugin-Einstellungen einen Schlüssel für Claude, OpenAI, Gemini oder Grok einfügen oder Ollama bzw. einen CLI-Anbieter wählen.",
  "onboarding.connection.title": "Verbindung testen",
  "onboarding.connection.hint": "Sendet einen kurzen Ping, um Schlüssel, Modell und Netzwerk zu prüfen.",
  "onboarding.connection.action": "Verbindung testen",
  "onboarding.chat.title": "Ersten Chat starten",
  "onboarding.chat.hint": "Eine Notiz öffnen und einen Chat dazu starten.",
  "onboarding.chat.action": "Neuer Chat",

  // ── Settings: CLI providers ─────────────────────────────────────
  "settings.cli.help.claude":
    "Nutzt die installierte Claude Code CLI und das Konto, bei dem sie angemeldet ist (vorher `claude auth login` in einem Terminal ausführen). Die eigenen Bedingungen und Nutzungslimits der CLI gelten.",
  "settings.cli.help.codex":
    "Nutzt die installierte Codex CLI und das Konto, bei dem sie angemeldet ist (vorher `codex login` in einem Terminal ausführen). Die eigenen Bedingungen und Nutzungslimits der CLI gelten.",
  "settings.cli.help.gemini":
    "Nutzt die installierte Gemini CLI und das Konto, bei dem sie angemeldet ist (einmal `gemini` in einem Terminal starten und anmelden). Die eigenen Bedingungen und Nutzungslimits der CLI gelten.",
  "settings.cli.desktopNote":
    "Kommandozeilen-Anbieter (Claude Code, Codex, Gemini CLI) führen ein Programm auf dem Rechner aus und funktionieren daher nur in Obsidian Desktop. Auf Mobilgeräten einen API-Anbieter (Claude, OpenAI, Gemini, Grok) oder einen erreichbaren Ollama-Server wählen.",
  "settings.cli.privacy.claude":
    "Ausgeschlossene Ordner, der Einstellungsordner von Obsidian sowie die Chat- und Snapshot-Ordner von ogstack sind für die Lesewerkzeuge der CLI gesperrt; der Ausschluss per Frontmatter pro Notiz lässt sich innerhalb der CLI nicht durchsetzen.",
  "settings.cli.privacy.codex":
    "Ausschlüsse privater Ordner lassen sich innerhalb von {label} nicht durchsetzen: Sie kann jede Datei im Tresor lesen (Codex kann auch außerhalb lesen).",
  "settings.cli.privacy.other":
    "Ausschlüsse privater Ordner lassen sich innerhalb von {label} nicht durchsetzen: Sie kann jede Datei im Tresor lesen.",
  "settings.cli.keyStorage.available":
    "Mit einer CLI? Der Geheimspeicher wird empfohlen: Umgebungszeilen dafür können Tokens enthalten und werden deshalb nur dort abgelegt, nie in data.json.",
  "settings.cli.keyStorage.unavailable":
    "Mit einer CLI? Umgebungszeilen dafür lassen sich nur im Geheimspeicher von Obsidian ablegen, den diese Obsidian-Version nicht bietet; das Feld bleibt daher deaktiviert.",
  "settings.cli.model.help":
    "Leer lassen, um das Standardmodell der CLI zu nutzen. Jeder Modellname, den die CLI akzeptiert, ist möglich.",
  "settings.cli.model.placeholder": "CLI-Standard",
  "settings.cli.test.desc":
    "Sendet eine kurze Testnachricht über die CLI (Abbruch nach 60 Sekunden). Das verbraucht etwas vom Konto, bei dem die CLI angemeldet ist. Für eine kostenlose Prüfung ohne Nachricht unten bei Provider health auf „Prüfen“ klicken. Prüft auch das Modell zur Notizsortierung, wenn es aktiv ist.",

  // CLI binary path
  "settings.cli.path.name": "Pfad zur CLI",
  "settings.cli.path.placeholder": "automatisch erkennen",
  "settings.cli.path.help":
    "Optional. Leer lassen: ogstack sucht im PATH und dann in den üblichen Installationsordnern. Einen vollständigen Pfad nur einfügen, wenn die CLI woanders liegt, oder unten bei Provider health auf „Erkennen“ klicken. Ein Pfad pro CLI; er muss einzeilig sein (max. 1024 Zeichen).",
  "settings.cli.path.rejected":
    "Pfad abgelehnt — er muss einzeilig sein (max. 1024 Zeichen). Leer lassen für automatische Erkennung.",
  "settings.cli.path.otherCli":
    "Das sieht nach dem Programm einer anderen CLI aus, nicht nach {label}. Den Pfad zum Programm {label} einfügen oder leer lassen für automatische Erkennung. (nicht gespeichert)",

  // Provider health row and CLI status card
  "settings.health.main": "Hauptanbieter",
  "settings.health.also": "Zusätzlich eingerichtet",
  "settings.health.head": "{who}. Modell: {model}.",
  "settings.health.cliDefault": "Standard des Kommandozeilen-Tools",
  "settings.health.connection": "{head} Verbindung: {mode}.",
  "settings.health.mobile": "{base} Auf Mobilgeräten nicht verfügbar.",
  "settings.cli.card.checking": "Wird geprüft…",
  "settings.cli.card.notChecked":
    "Noch nicht geprüft. Auf „Prüfen“ klicken: kostenlos, es wird nichts an das Modell gesendet.",
  "settings.cli.card.usePath": "Diesen Pfad verwenden",
  "settings.cli.card.check": "Prüfen",
  "settings.cli.card.detect": "Erkennen",
  "settings.cli.card.sendTest": "Testnachricht senden",
  "settings.cli.card.checkFailed": "✕ Die Prüfung ist fehlgeschlagen. Bitte erneut versuchen.",
  "settings.cli.card.detecting": "Login-Shell und übliche Installationsordner werden durchsucht…",
  "settings.cli.card.notFoundShell":
    "✕ Weder in den Ordnern der Login-Shell noch in den üblichen Installationsordnern gefunden. {label} installieren oder den vollständigen Pfad oben einfügen.",
  "settings.cli.card.notFound":
    "✕ In den üblichen Installationsordnern nicht gefunden. {label} installieren oder den vollständigen Pfad oben einfügen.",
  "settings.cli.card.foundOnPath": "Im PATH gefunden unter {path}. Nichts einzustellen.",
  "settings.cli.card.found": "Gefunden unter {path}. Auf „Diesen Pfad verwenden“ klicken, um ihn zu speichern.",
  "settings.cli.card.detectFailed": "✕ Die Erkennung ist fehlgeschlagen. Stattdessen den vollständigen Pfad oben einfügen.",
  "settings.cli.card.sending":
    "Testnachricht wird gesendet… (bis zu 60 Sekunden; das verbraucht etwas vom Nutzungskontingent des CLI-Kontos)",

  // CLI switches and environment box
  "settings.cli.loginOnly.name": "Nur die eigene Anmeldung der CLI verwenden (API-Schlüssel in der Umgebung ignorieren)",
  "settings.cli.loginOnly.desc":
    "Empfohlen. Ist in der Umgebung ein API-Schlüssel gesetzt, würde die CLI diesen abrechnen statt des angemeldeten Kontos; bei aktivierter Option blendet ogstack API-Schlüssel-Variablen vor der CLI aus.",
  "settings.cli.env.name": "Umgebungsvariablen für {label} (erweitert)",
  "settings.cli.env.desc":
    "Ein KEY=VALUE pro Zeile, wird beim Start an die CLI übergeben (zum Beispiel HTTPS_PROXY=http://proxy.example:3128). Nur im Geheimspeicher abgelegt, nie in data.json. Bei aktivierter Nur-Anmeldung-Option werden auch Namen entfernt, die der CLI einen API-Schlüssel geben würden (etwa ANTHROPIC_API_KEY).",
  "settings.cli.env.reasonNoSecret":
    "Dieses Feld ist deaktiviert, weil diese Obsidian-Version keinen Geheimspeicher bietet und diese Zeilen Geheimnisse enthalten können.",
  "settings.cli.env.reasonNotInUse":
    "Dieses Feld ist deaktiviert, bis oben „Keep API keys out of data.json“ aktiviert ist, weil diese Zeilen Geheimnisse enthalten können.",
  "settings.cli.direct.name": "CLI darf Dateien direkt bearbeiten (nicht durch das Schreib-Gate von ogstack geschützt)",
  "settings.cli.direct.help":
    "Standardmäßig aus. Nur Claude Code kann Dateien so bearbeiten, und nur in den Ordnern unter „Folders agents may write to“; der Einstellungsordner von Obsidian, _agent und ausgeschlossene Ordner bleiben tabu. Es gibt weder Diff-Freigabe noch Snapshot, ogstack kann diese Änderungen also nicht rückgängig machen. Erfordert aktiviertes „Allow agent file writes“ und mindestens einen erlaubten Ordner. Codex CLI und Gemini CLI bleiben immer schreibgeschützt.",
  "settings.cli.direct.missingWrites": "„Allow agent file writes“ aktivieren",
  "settings.cli.direct.missingFolder": "unten mindestens einen Ordner hinzufügen",
  "settings.cli.direct.join": "{a} und {b}",
  "settings.cli.direct.inactive": "{help} ⚠ Noch nicht aktiv: {missing}.",

  // Ranking provider
  "settings.rank.cliWarning":
    "Die Sortierung würde über {label} laufen, die für jede Sortieranfrage einen vollständigen Agenten startet: langsam, und es verbraucht Nutzungskontingent des CLI-Kontos. Stattdessen einen API-Anbieter (zum Beispiel einen günstigen Gemini-Schlüssel) oder Ollama als Sortier-Anbieter wählen.",
  "settings.rank.cliPath.name": "CLI-Pfad für die Sortierung",
  "settings.rank.cliPath.help":
    "Optionaler Programmpfad für die Sortierung. Leer lassen, um den oben für diese CLI gesetzten Pfad zu nutzen oder automatisch zu erkennen. Der Pfad muss einzeilig sein (max. 1024 Zeichen).",
  "settings.rank.cliPath.rejected": "Pfad abgelehnt — er muss einzeilig sein (max. 1024 Zeichen). (nicht gespeichert)",
  "settings.rank.cliPath.otherCli":
    "Das sieht nach dem Programm einer anderen CLI aus, nicht nach {label}. Den richtigen Pfad einfügen oder leer lassen. (nicht gespeichert)",

  // ── First-run note (written to the vault once) ──────────────────
  "gettingStarted.note": NOTE_DE,
};
