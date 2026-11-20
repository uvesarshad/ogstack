// German first-run note: the translation of note-en.ts. Same markdown template rules:
// backticks and ${ are escaped. Code, frontmatter keys, command names and links stay as in English.

export const NOTE_DE = `# Willkommen bei ogstack ✦

**ogstack** ist installiert — ein Tresor-bewusstes KI-Skill-System für Obsidian. Verlinkte Notizen werden zum Kontext jeder Unterhaltung. Diese Notiz ist eine Kurzreferenz. Sie kann behalten, bearbeitet oder gelöscht werden, sobald alles läuft.

> **Tipp:** Diese Notiz ist eine normale Markdown-Datei. Sie lässt sich frei bearbeiten — sie wird nicht neu erstellt, außer das Plugin wird deinstalliert und neu installiert.

---

## 1. API-Schlüssel hinzufügen (60 Sekunden)

**Einstellungen → ogstack** öffnen und einen Anbieter wählen:

| Anbieter | Kostenlos? | Am besten für |
|---|---|---|
| **Claude** (Anthropic) | Kostenpflichtige API | Standard. Beste Argumentation, Agent-Skills funktionieren hier. [Schlüssel holen](https://console.anthropic.com/) |
| **OpenAI** | Kostenpflichtige API | GPT-5, GPT-4o. [Schlüssel holen](https://platform.openai.com/api-keys) |
| **Gemini** | Gratis-Kontingent | Großzügiges Gratis-Kontingent. [Schlüssel holen](https://aistudio.google.com/apikey) |
| **xAI / Grok** | Kostenpflichtige API | Grok-Modelle. [Schlüssel holen](https://console.x.ai/) |
| **Ollama** | Kostenlos, lokal | Datenschutz zuerst. Führt Modelle auf dem eigenen Rechner aus. Kein Schlüssel nötig. |
| **Claude Code / Codex / Gemini CLI** | Konto der CLI | Nutzt das bereits installierte Programm und das Konto, mit dem es angemeldet ist; dessen eigene Bedingungen und Nutzungslimits gelten. Kein API-Schlüssel in ogstack. In den Einstellungen auf **Prüfen** klicken, um zu sehen, ob es installiert und angemeldet ist. |

Bei einem API-Anbieter den Schlüssel einfügen, das Modell wählen (die Vorgaben sind sinnvoll), auf **Test connection** drücken — fertig. Jeder Anbieter behält seinen eigenen Schlüssel und sein eigenes Modell, ein Wechsel schickt also nie den Schlüssel eines Anbieters an einen anderen.

---

## 2. Unterhaltung starten

Drei Wege, ogstack zu öffnen:

- **Schwebende Leiste** — den Befehl **ogstack: Show AI bar** ausführen (Standard-Tastenkombination **Strg/Cmd + Umschalt + Leertaste**; änderbar unter **Einstellungen → Tastenkombinationen**). Die Kopfzeile ziehen verschiebt die Leiste, die Ecke ziehen ändert die Größe. Die Geometrie bleibt erhalten, und **Einstellungen → ogstack → Reset bar position** setzt sie zurück.
- **Seitenleiste** — auf das Zauberstab-Symbol in der linken Leiste klicken. Der gesamte Verlauf auf einem Bildschirm.
- **Chat pro Notiz** — beide Oberflächen binden sich automatisch an die aktive Notiz. Wechselt die Notiz, folgt der Chat.

In der Eingabezeile:

- Eine Nachricht eingeben → normal chatten, der Tresor-Kontext wird automatisch angehängt
- \`/\` eingeben → einen Skill wählen (research, plan, review, …)
- \`@\` eingeben → eine bestimmte Notiz erwähnen, um ihren Inhalt für diese Runde einzubinden

---

## 3. Einen eingebauten Skill ausprobieren

Eine Notiz mit verlinkten Notizen (\`[[Andere Notiz]]\`-Verweisen) öffnen. Dann im Chat:

- **\`/research\`** — fasst die verlinkten Notizen zu einem strukturierten Recherche-Überblick zusammen
- **\`/plan\`** — entwirft aus den Zielen einen Projektplan
- **\`/outline\`** — erstellt aus verlinkter Recherche eine Gliederung
- **\`/campaign\`** — macht aus Produkt- und Zielgruppen-Notizen eine Marketingkampagne
- **\`/review\`** — redaktionelle Kritik der aktiven Notiz

Der Skill liest die verlinkten Notizen (bis zur eingestellten Tiefe), gibt sie mit dem passenden System-Prompt an das Modell und streamt die Antwort. Mit **Insert at cursor**, **Append** oder **Copy** an jeder Antwort lässt sie sich in die Notiz übernehmen.

---

## 4. Eigene Skills hinzufügen

Skills liegen im Ordner \`_agent/\` des Tresors. Drei gültige Aufbauten:

\`\`\`
_agent/
├── quick-note.md                       ← flach (einzelne Datei)
├── competitor-analysis/
│   └── SKILL.md                        ← als Ordner (mit optionalen Ressourcen daneben)
└── gstack-bundle/                      ← als Bündel (eine ganze Sammlung)
    ├── research/SKILL.md
    ├── plan/SKILL.md
    └── ship/SKILL.md
\`\`\`

Jede \`SKILL.md\` beginnt mit Frontmatter:

\`\`\`markdown
---
name: my-skill
description: One-line summary that shows in the / picker
mode: oneshot          # or "interactive" — interactive skills can ask questions via <ASK>
output: inline         # or "new-note"
max_depth: 3
max_tokens: 6000
---

Your system prompt goes here.

The placeholder \`{{VAULT_CONTEXT}}\` gets replaced with the linked-note context.
\`\`\`

Nach dem Speichern erscheint die Datei innerhalb von 2 Sekunden als \`/my-skill\` — ohne Neustart. In der Befehlspalette erscheinen eigene Skills als **ogstack: gs: My Skill** (\`gs:\` eingeben, um sie aufzulisten).

### Skills importieren

**Befehlspalette → „ogstack: Import skill from GitHub“** öffnet den Import-Dialog. Möglich ist:

- Eine GitHub-**Repo-URL** einfügen (z. B. \`https://github.com/owner/skills\`) → das Repo wird durchsucht, die zu installierenden Skills lassen sich auswählen
- Eine **URL zu einer einzelnen Datei** einfügen (z. B. \`…/blob/main/skill.md\`) → genau dieser Skill wird importiert
- Auf **Import local files** klicken → Dateiauswahl für SKILL.md-Dateien, die schon auf dem Rechner liegen

### Optional: Community-gstack-Skills

Nichts wird automatisch heruntergeladen. Für die Community-Skills von gstack den Befehl **ogstack: Install gstack skills (optional)** ausführen (oder die Schaltfläche im Willkommensdialog bzw. unter Einstellungen → ogstack nutzen). Vor dem Schreiben nach \`_agent/gstack/\` werden die vollständige Dateiliste und der genaue GitHub-Commit angezeigt.

---

## 5. Interaktive Rückfragen

Braucht ein Skill eine Klärung, fragt er über das \`<ASK>\`-Protokoll — die Frage erscheint als echtes Formular statt als Fließtext:

- Einfache Frage → Textfeld
- Einfachauswahl → Optionsfelder
- Mehrfachauswahl → Kontrollkästchen
- Immer mit einer Zeile **Other**, die ein freies Textfeld einblendet

Mit **Enter** absenden (Umschalt+Enter für Zeilenumbrüche).

---

## 6. Lange Unterhaltungen

Wird ein Chat lang, bietet ogstack an, ihn zu **verdichten (Compact)**. Die letzten zwei Runden bleiben wörtlich erhalten; alles davor wird in einer führenden Stichpunkt-Nachricht zusammengefasst. Agent-Werkzeugaufrufe überstehen die Verdichtung, damit der Agent bereits gelesene Notizen nicht erneut durchsucht.

Mit **Save to note** in der Werkzeugleiste lässt sich vor dem Verdichten das gesamte Protokoll in die gebundene Notiz schreiben, um den vollständigen Verlauf zu sichern.

---

## Wo was liegt

- \`_agent/\` — eigene Skills
- \`_agent/chats/\` — gespeicherte Chats (eine Datei pro Chat)
- \`plugins/ogstack/data.json\` im Konfigurationsordner des Tresors — die Einstellungen (und API-Schlüssel, außer die Obsidian-Version legt sie im Geheimspeicher ab)

> **Datenschutzhinweis:** Mit einem Cloud-Anbieter (Claude, OpenAI, Gemini, Grok) wird der Text der offenen Notiz und ihrer verlinkten Notizen an diesen Anbieter gesendet. Ein CLI-Anbieter reicht ihn an die installierte CLI weiter, die ihn an ihre Firma (Anthropic, OpenAI oder Google) sendet; Codex und Gemini CLI können mit ihren eigenen Werkzeugen außerdem andere Dateien im Tresor lesen. Ordner, die draußen bleiben sollen, unter **Einstellungen → ogstack → Privacy** eintragen, oder \`private: true\` ins Frontmatter einer Notiz schreiben. In Obsidian-Versionen ohne Geheimspeicher liegen API-Schlüssel im Klartext in der Plugin-Datei \`data.json\` (im Konfigurationsordner des Tresors); Synchronisation über Dritte (Git, Dropbox, iCloud) überträgt diese Datei MIT — sie sollte ausgeschlossen werden, wenn der Tresor an einen öffentlichen Ort synchronisiert wird.

---

## Weiterführend

- **GitHub**: [ogstack-Repo](https://github.com/uvesarshad/ostack) — Issues, PRs, Diskussion
- **Sponsor**: [GitHub Sponsors](https://github.com/sponsors/uvesarshad) — wenn das Zeit spart, gern die Entwicklung unterstützen
- **Entwickelt von** [Uves Arshad](https://x.com/uvesarshad)

Inspiriert von [gstack](https://github.com/garrytan/gstack) von [Garry Tan](https://x.com/garrytan).

---

*Diese Notiz kann gelöscht werden, sobald sie nicht mehr gebraucht wird.*
`;
