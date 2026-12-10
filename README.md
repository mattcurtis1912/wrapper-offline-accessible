<div class="head" align="center">
  <h1>Wrapper: Offline Accessible</h1>
  <p><b>A version of Wrapper: Offline made for blind and visually impaired users.</b></p>
  <p><b>This project is not affiliated with or endorsed by GoAnimate Inc., or their product, Vyond. Wrapper: Offline is a decentralized, open-source initiative developed exclusively for archival purposes. It operates on a non-profit basis and does not accept any form of donations.</b></p>
  <br/>
</div>

## What this is

This is an unofficial, accessibility-focused version of
[Wrapper: Offline](https://github.com/wrapper-offline/wrapper-offline). It lets
blind and visually impaired people make GoAnimate-style videos and characters
with a screen reader (NVDA, JAWS or Narrator) and a keyboard, without needing to
see the screen.

The original Wrapper: Offline uses the old GoAnimate Flash editor, which a
screen reader can't use at all. This version adds a new video editor and
character creator made of ordinary buttons, lists and form fields. They save
real GoAnimate videos and characters, which play in the normal player and can
still be opened in the Flash editor.

This is not the official Wrapper: Offline, and the Wrapper: Offline team does
not support it. Please don't ask them for help with it. If something in this
version doesn't work, open an issue here.

## What's added

### Accessible video editor
Open it from the sidebar with **New > Create a video (accessible editor)**, or
pick **Edit in the accessible editor** on any video in your list.

- The whole editor is made of headings, labelled fields and lists, so you can
  move around it with your screen reader's normal keys.
- **Scenes:** add, delete and reorder them (a new scene can carry on from the
  one before it), choose a background or a ready-made
  room with furniture, and set how long each scene lasts.
- **Characters:** add stock or your own characters, and choose their action,
  expression, which way they face, where they stand, and what they hold or wear.
- **Props:** search for and add props, set their position, size, height, layer
  and facing, or upload your own picture as a prop.
- **Steps, in order:** each scene is a list of things that happen:
  - A character says a line, with a text-to-speech voice, a recording from your
    microphone, or an audio file you upload.
  - A character does an action without talking.
  - Two characters interact, for example a push or a hug.
  - A character walks, runs or slides to a new spot.
  - A pause.
- You can listen to voices and lines before adding them, and move steps earlier
  or later.
- **Music and sound effects**, with volume and fades.
- Each change is spoken back to you, for example "Step 3 added: Bob says: Hello".
- **Ctrl+S** saves.

### Voices on your own computer
Besides the online voices, the accessible editor can use:
- **SAPI 5 and SAPI 4 voices** installed in Windows. SAPI 4 control tags (like
  `\pau=1000\`) and SAPI 5 SSML tags in a line change the voice instead of
  being read out.
- **The DoubleTalk RC8650 speech chip**, emulated by
  [librc8650](https://github.com/guilevi/librc8650): Perfect Paul, Vader,
  Big Bob, Precise Pete, Ricochet Randy, Biff, Skip and Robo Robert. The chip's
  firmware belongs to RC Systems and **is not included**. If you have your own
  firmware file (`.srec` or `.srec.gz`), choose **RC8650 DoubleTalk** as the
  voice engine and add the file there. If you already use the RC8650 add-on for
  NVDA, its firmware is found automatically. RC8660 firmware works too. Needs
  64-bit Windows with the .NET Framework 4, which Windows 10 and 11 already
  have.

### Accessible character creator
Open it from **New > Create a character (accessible creator)**. Choose the
name, style, body type, every part and every colour from labelled lists.

### Export to MP4
Videos can be exported as MP4 files you can upload anywhere. The sound is mixed
straight from the video's own sound files, so your screen reader's speech
doesn't end up in the video.

### Screen reader support across the app
- Headings, labels and landmarks throughout the app.
- Menus, dropdowns and dialogs work with the keyboard and keep focus in the
  right place.
- Important changes are announced, and errors interrupt so you don't miss them.
- A clear focus outline everywhere, including dark mode.
- Animations are turned off if you have reduced motion turned on in Windows.

## Downloads / Installation
Download the latest Windows build from the
[Releases page](../../releases/latest). Extract the zip and run
`Wrapper Offline Accessible.exe` from the extracted folder. (If you built it
yourself with `npm run package`, the executable is `wrapper-offline.exe`.)

## Development
To run Offline with a development server, run the following under the root folder of Offline:
```
npm run dev
```

### Previewing
To run Offline without starting a development server:
```
npm run preview
```

### Packaging
`npm run build` only compiles the app into `dist`; it does not create an executable.
To build the Windows executable, with the `resources` folder it needs, run:
```
npm run package
```
The executable is `wrapper-offline-win32-x64/wrapper-offline.exe` inside the generated folder.

Notes on the movie file format the accessible editor writes are in
[`docs/accessible-editor/movie-format.md`](docs/accessible-editor/movie-format.md).

## License
Most of this project is free/libre software[1] under the MIT license. You have the freedom to run, change, and share this as much as you want.
FFmpeg is under the GNU GPLv2 license, which grants similar rights, but has some differences from MIT. Flash Player (`resources/plugins`) and GoAnimate's original assets (`resources/static`) are proprietary and do not grant you these rights, but if they did, this project wouldn't need to exist.

The RC8650 library (`resources/rc8650/rc8650_64.dll`, [librc8650](https://github.com/guilevi/librc8650) 0.4.0 by guilevi) is under the GNU GPL version 3 or later. It runs only inside a separate helper program and is never loaded into the app itself. Its license and where to get its source are in `resources/rc8650/`. The RC8650 firmware is RC Systems' copyrighted code and is not part of this project.

## Credits
All of the original program is the work of the
[Wrapper: Offline](https://github.com/wrapper-offline/wrapper-offline) team.
This version only adds accessibility on top of it.

These are unaffiliated people that they haven't directly done anything for the project but still deserve credit for their things. Kinda like a shoutout but in a project's readme. ***Please do not contact them about Wrapper: Offline.***

Name | Contribution
---- | ----
[Vyond](https://vyond.com) | Creators of the themes we love
[VisualPlugin](https://github.com/Windows81) | GoAnimate Wrapper, character dump
[It'sJay](https://github.com/PoleyMagik) | Asset store archive, client modifications
[guilevi](https://github.com/guilevi) | librc8650, the RC8650 speech chip emulation

No members of the original GoAnimate Wrapper team are officially working on Offline, even if they have contributed. Some members of the original team have asked to not be given credit, and they have been removed.

## Footnotes
[1] - See <https://www.gnu.org/philosophy/free-sw.html> for a better definition of free software.
