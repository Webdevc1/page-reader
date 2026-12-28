# Page Reader

Opens any web page and reads it aloud in Alcom's voice, or in one you mix yourself. Each sentence lights up on the page while it is spoken.

Double-click `run.bat`. If the Alcom desktop mate is in the folder next to this one, the reader shares its voice model and libraries, so nothing is downloaded.

## Reading

- Paste a link in the box and press **Read it aloud**. Words that aren't a link are searched on Google.
- Or copy a link, or any text, in another app and press **Ctrl+Alt+R** (while the reader is running).
- **PDFs**: paste the link, drop the file on the window, or press **Open a file**.
- **Any window on your screen**: click on it and press **Ctrl+Alt+S** (while the reader is running).
- **A page you have to sign in for** (a Google document, a mail, a course): open it in Chrome and press the **Send to Page Reader** button there. See below.
- Or tell Alcom: "Captain, read this page to me", or "read what I copied".
- **Double-click a sentence** to read from there. Right-click for "Read from here", "Read the selected text" and "Open this link and read it".
- The strip at the bottom has one bar per sentence. Tall bars are headings. Click one to jump to it.
- The first button (top left) opens your reading list. Pages continue where you stopped.

| Keys | |
|---|---|
| Ctrl+Space | Play or pause |
| Ctrl+Right, Ctrl+Left | Next or previous sentence |
| Ctrl+L | Go to the address box |
| Ctrl+K | Key points |
| Ctrl+J | Ask Claude |

## Key points

Open an article and the AI on your laptop picks out what matters while the page is being read to you. When it is done:

- the sentences behind the key points light up on the page (the top two in amber) and the rest fades,
- a table shows each point, how and why it happens, the sentence on the page that says it, and what the AI took from that sentence.

Click a quote to see it on the page. **Read these aloud** speaks only the key points. **Top 2 only** keeps the two that matter most. **Copy table** copies it for your notes, with the quotes. **Key points** at the top opens and closes it, and **Do it again** asks for a fresh set.

It needs Ollama running, and uses the model Alcom is set to. While a game or a recording has the graphics card (the Keeper decides), it rests. To stop it from starting by itself, untick "Pick out the key points when I open an article" in the Voice panel.

### Ask Claude

**Ask** opens a chat next to the page. Claude can see the page's text, where you are in it, what you selected and your key points table. Click a source in an answer to see that sentence on the page. Select text and right-click for "Ask Claude about this". **Check it** in the key points bar makes Claude check the table against the page, row by row.

This runs Claude Code, Anthropic's own program, signed in with your own Claude plan, and counts towards your plan's limits. The panel helps you install it and sign in the first time. The reader never sees your password, and it never uses an API key.

- When you ask, the page's text is sent to Claude. The simple explanations in the table are sent when you press Explain simply, or for every table if you chose that (see Key points). Everything else in the reader stays on this computer.
- Claude can search the web, except about text from your screen. It has no other tools here: it can't open or change files.
- Every page has its own chat, until you close the reader. Claude Code keeps its usual history on your computer, but not for chats about your screen.
- It is not the same chat as the ones in the Claude app, and it can't change the reader itself.

### PDFs and scans

A PDF opens as its real pages, and everything works on it: reading aloud, highlights, key points (with page numbers) and pictures. Two-column papers are read column by column. Page numbers, footnotes, references and formulas are left out. A long PDF opens 100 pages at a time.

A scanned PDF or a photo of a page has no text in it, so the text reader built into Windows reads it first (up to 40 pages). PDFs with a password can't be opened.

### Your screen

**Ctrl+Alt+S** takes one picture of the window in front, reads the text in it and opens it here. Menus and short labels are skipped. Only what is visible is read, so scroll and press it again for more. The picture and the text are never saved, not even in the key points file or the log.

### Pages that need a sign-in

Google blocks its sign-in inside every app that has its own browser window ("This browser or app may not be secure"). So the reader doesn't sign in at all. It has a small button for Chrome, in the folder `chrome`, that hands over the page you are looking at.

**Get it, once:** press **Get the button** on the start screen and follow the four steps. Keep the `chrome` folder where it is, because Chrome loads it from there.

**Use it:** open the reader, go to the page in Chrome and click the button, or press Alt+R. If you select text first, only that text is sent. In Gmail it takes the open mail. PDFs you can only see when signed in work too.

- The button only does something when you click it, and it only talks to the reader on this computer.
- These pages are treated like your screen: they are not in the reading list, their key points are not saved, and nothing is sent to Claude or looked up online unless you press **Ask** or **Explain simply**.
- Pictures that need a sign-in themselves can be missing in the copy.

### Charts and pictures

**Pictures** at the top lists the charts, diagrams and photos on the page, or the figures in a PDF. Press **Explain**, or right-click a picture and choose "Explain this picture". It needs a model in Ollama that can see, like `qwen3.5:4b`. It can misread numbers. Once explained, Alcom says the explanation when he gets to that picture.

### YouTube videos

Paste a video link the same way (short links and Shorts work too). The reader pauses the video, opens YouTube's own transcript and makes the same table from it. Every quote has its time: click it and the video plays from there, with the line lit up in the transcript. **Copy table** turns the times into links. If an ad is playing, the video jumps when the ad ends.

When you click through to another video inside YouTube, nothing starts by itself. Press **Key points** when you want it. A video without a transcript can't be done, and a mistake in YouTube's automatic captions ends up in the table.

The last two columns explain it further. **Explained like you're five** tells the "How and why" as a little story with everyday things. **Where it looked online** links the web pages that were looked up for that row, and what each one gave. They fill in when you press **Explain simply**:

- by **Claude**, if Claude Code is set up (see Ask Claude). It searches the web and also says so when a row of the table is wrong. For this, the table and the text around each quote are sent to Claude, and it counts towards your plan's limits.
- or by **Llama**, for free, with Wikipedia as its only source online. This also takes over when Claude isn't set up or its limit is used up.

In the Voice panel you can have it done by itself for every table, by Claude or by Llama. With Claude, that sends every table the reader makes, also for pages you only opened, so it is off until you choose it. Only pages that really came back from a search are listed. For text from your screen nothing happens until you press **Explain simply**, and nothing is looked up online.

How it stays honest: the AI only names sentence numbers, and the quotes are copied from the page by the app. A point that its sentences don't back up is thrown out, a number the page never mentions is flagged, and so is a condition the point leaves out ("only for larger models"). That catches inventions, not every misunderstanding, so check the quote when it matters.

If the points are poor, `logs/key-points.log` has what the AI answered last time.

## Voices

The **Voice** button has 11 ready-made voices and a mixer: two of 27 base voices, how much of each, a pitch and a sound. Name a mix to save it.

## What it reads

The article, without menus, ads and cookie boxes. Tables are read row by row with their column names, formulas in words, and charts by their written description. For what is inside a chart, see "Charts and pictures" below. Citation numbers, references and code are skipped; the Voice panel can turn citations and code back on.

Hindi, Spanish, French, Italian and Portuguese pages are recognised by themselves and read by a native voice, with the pitch and sound of the voice you picked. Key points on those pages are written in that language. For other languages there is no voice, but key points still work.

## How it works

- `main.js`: the window, with the web page in its own sandboxed view.
- `page/scan.js`: runs inside the page. Mozilla's Readability finds the article on a copy, and the text is matched back to the real page for the highlight.
- `page/speech.js`: cuts sentences and turns symbols, links and LaTeX into words. Tests: `npm test`.
- `ask.js`: runs Claude Code, for the chat and for the simple explanations.
- `simple.js`: the free way to do those explanations, with Llama and Wikipedia.
- `paper/`: the viewer for PDFs, scans and screenshots (Mozilla's pdf.js). `layout.js` works out columns, paragraphs and what to leave out.
- `chrome/`, `receive.js`: the button for Chrome, and the part that takes its pages. It listens on this computer only and lets nobody in but that button.
- `screen/`: takes the picture of a window and reads text with Windows' own text reader.
- `see.js`: explains pictures with a model that can see.
- `espeak/`: how words sound in Hindi, Spanish, French, Italian and Portuguese.
- `page/video.js`: opens a YouTube transcript and turns its lines into sentences with times.
- `digest.js`: the key points. Cuts the page into parts, asks Ollama, and checks every point against its sentences.
- `engine.js`, `voice-worker.js`: Kokoro-82M on the CPU, in a separate process. Everything is spoken on this computer; no text is sent anywhere, except to Claude (Ask, and the simple explanations), and search words to Wikipedia when Llama explains.
- `ui/`: the controls, the player and the voice recipes (`ui/voices.js`).

Settings and the reading list are saved in `%APPDATA%\page-reader\reader.json`, and finished key points in `key-points.json` next to it.

## Credits

Kokoro-82M voices and kokoro-js text rules (Apache-2.0), Mozilla Readability and pdf.js (Apache-2.0), eSpeak NG (GPL-3.0, in `espeak/`), Atkinson Hyperlegible Next font (SIL OFL).
