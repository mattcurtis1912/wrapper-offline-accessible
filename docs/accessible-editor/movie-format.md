# Movie XML format (as written by the Flash video editor)

Everything here was observed by making videos in the original Flash editor
(go_full.swf, Wrapper: Offline 2.1.0) and reading what it saved. The saved files
are in `reference-movies/`. Nothing here is guessed; anything not yet observed
is listed under "Still to observe".

The server stores each video as `<id>.xml` + `<id>.png` (thumbnail) in the
`_SAVED` folder of the app's user data folder. The editor sends a zip with
`movie.xml` to `POST /goapi/saveMovie/` (`body_zip` base64, `thumbnail_large`
base64 png, optional `movieId`); the server answers `0<id>`.

## Timing

- 24 frames per second. All times are in frames.
- Film `duration` attribute = total frames / 24, rounded to one decimal
  (69 + 60 frames -> `5.4`).
- A scene's length is its `adelay` attribute, in frames. New scenes get 60
  (2.5 s). When a voice line is added, the scene grows to fit it (69 frames for
  a 68-frame line starting at frame 1).

## Film

```xml
<film copyable="0" duration="5.4" published="0" pshare="0" isWide="1">
  <meta>
    <title><![CDATA[...]]></title>
    <tag><![CDATA[]]></tag>
    <hiddenTag><![CDATA[]]></hiddenTag>
    <desc><![CDATA[]]></desc>
    <mver><![CDATA[4]]></mver>
    <studio>...hash...</studio>
    <thumbnail index="0"/>
    <palette> 13 x <color value="333333"/> ... </palette>
  </meta>
  <scene .../> (one per scene, in order)
  <sound .../> (all sounds, after the scenes)
  <linkage>...</linkage> (one per voice line)
</film>
```

## Scene

```xml
<scene id="SCENE0" adelay="69" lock="N" index="0" color="16777215"
       guid="20D2D3AD-9943-A193-BAB2-1330106E8A98" combgId="custom.cbg_bedroom">
  <durationSetting countMinimum="1" countTransition="1" countAction="1"
                   countBubble="1" countSpeech="1"/>
  <bg id="cbg_bedroom_BG65" index="0"><file>custom.bedroom_bg.swf</file></bg>
  ...props, chars...
  <effectAsset id="EFFECT0" themecode="common" index="4">
    <effect x="0" y="0" w="550" h="310" rotate="0" id="cut" type="ZOOM"
            isCut="true" isPan="false"/>
    <x>47</x><y>24</y><width>550</width><height>354</height>
    <speech>0</speech>
  </effectAsset>
</scene>
```

- `index` = scene order (0-based). `guid` = random GUID per scene.
- `combgId` is present when the background is a theme "composite background"
  (`compositebg` in theme.xml): a background plus attached props. The attached
  props are written as `<prop ... attached="Y">` in the scene.
- Every scene has a default camera: a `cut` ZOOM effect framing the stage
  (550 x 310 visible area for widescreen).
- Child `index` attributes are layer order.

## Background

`<bg id="..." index="0"><file>{theme}.{background id}</file></bg>`
e.g. `custom.bedroom_bg.swf`. Background ids come from theme.xml `<background id=...>`.

## Prop

```xml
<prop id="PROP124" index="3" attached="Y">
  <file>custom.bedroom_blanket_bed.swf</file>
  <x>434</x><y>251</y><xscale>1</xscale><yscale>1</yscale>
  <face>1</face><rotation>0</rotation>
</prop>
```

## Character

```xml
<char id="AVATOR129" index="4" raceCode="1">
  <action face="1" motionface="1">ugc.327412169.stand.xml</action>
  <x>322.6388889</x><y>217.1527778</y>
  <xscale>1</xscale><yscale>1</yscale><rotation>0</rotation>
</char>
```

- Character-creator characters (`raceCode="1"`): action file is
  `ugc.{character id}.{action}.xml` (`stand`, `dance`, `walk` observed).
- Facing: `face="1"` is the default direction, `face="-1"` is flipped.
- Facial expression adds a head entry:
  `<head id="PROP4" raceCode="1"><file>ugc.327412169.head.head_angry.xml</file></head>`
  ("Auto" = no head entry).
- Position x/y are stage coordinates.

### Movement (walking)

Movement is stored by giving each value a start and an end, comma separated,
plus an `assetMotion` marker. The action switches to the walk action and the
movement lasts the whole scene:

```xml
<char id="AVATOR129" index="4" raceCode="1">
  <action face="-1,-1" motionface="-1">ugc.327412169.walk.xml</action>
  <head ...>...</head>
  <x>322.6388889,422.6388889</x>
  <y>217.1527778,217.1527778</y>
  <xscale>1,1</xscale><yscale>1,1</yscale><rotation>0,0</rotation>
  <assetMotion ver="2"/>
</char>
```

The editor's "Add Movement" offers "Current action" or "Walk"; the default
added movement is 100 px to the right.

The movement's timing is a separate entry after the scene's camera:

```xml
<aTranList>
  <aTran id="0" target="AVATOR129" type="MotionPath" atype="Character"
         direction="2" section="6" timing="3" duration="24" delay="0">null</aTran>
</aTranList>
```

`duration` and `delay` are in frames (the default walk took 24 frames from the
start of a 69 frame scene). `direction`, `section` and `timing` were the same
every time and their meaning isn't known yet; the accessible editor copies
them as they are.

`motionface` is kept separately from `face`: flipping a character changed
`face` to -1 but left `motionface` at 1. Adding a movement set `motionface`
to the direction of travel.

## Voice lines (text-to-speech)

The editor asks the server for audio with `POST /goapi/convertTextToSoundAsset/`;
the result is saved as a user asset (`ugc.{assetid}.mp3`).

```xml
<sound id="SOUND1" index="0" track="0" vol="1" tts="1">
  <sfile>ugc.fb5b1f72.mp3</sfile>
  <start>1</start><stop>69</stop>
  <fadein duration="0" vol="0"/><fadeout duration="0" vol="0"/>
  <ttsdata>
    <type><![CDATA[tts]]></type>
    <text><![CDATA[Hello, this is a test of the accessible editor.]]></text>
    <voice><![CDATA[joey]]></voice>
  </ttsdata>
</sound>
<linkage>SOUND1,~~~AVATOR129,SCENE0~~~</linkage>
```

- `start`/`stop` are frames on the whole film's timeline (not per scene).
- The linkage ties the sound to the character in that scene (lip sync).

## Music and sound effects

Observed in reference movies 07, 08 and 09:

```xml
<sound id="SOUND0" index="0" track="0" vol="0.5" tts="0">
  <sfile>common.168_loop6_almost_back_to_life_0018.mp3</sfile>
  <start>1</start><stop>60</stop>
  <fadein duration="48" vol="0"/><fadeout duration="48" vol="0"/>
</sound>
```

- Written after the scenes, like voice lines, but with `tts="0"`, no
  `ttsdata` and no linkage.
- `vol` is a fraction; the Flash editor offers 10, 25, 50, 75, 100, 200, 400
  and 800 percent.
- "Add Default Fading" sets both fades to 48 frames (2 seconds), `vol="0"`.
- Duration "1 scene" set `stop` to the end of that scene (frame 60).
- Sounds that play at the same time get different `track` numbers (music 0,
  an overlapping effect 1); `index` counts up.
- The video does not get longer to fit music; it stops when the video ends.
- Sound files: `{theme}.{sound id}` from the theme's `<sound>` list (the
  shared ones are in the `common` theme), or `ugc.{asset id}` for uploads.
- The Flash editor measures the real audio length: a sound listed as 5329 ms
  got 128 frames, one listed as 17502 ms got 419. The accessible editor rounds
  up from the listed length, so it may differ by a frame (1/24 s).

Theme sound files: most are MP3 even when named .swf. 171 are Flash files
encrypted with GoAnimate's asset key ("sorrypleasetryagainlater") with the MP3
inside; the server decrypts them for previewing (src/main/server/utils/swfSound.ts).
90 in the Street Fighter, Star Trek, Domo, It's Happy Bunny and Underdog themes
use an unknown key and can't be previewed. 11 in the AKON, Willie Nelson and
Underdog themes are saved "Access Denied" error pages, not audio, and are
left out.

## New scene

"Add scene" copies the previous scene's end state (characters stand where
their movement ended, expressions kept) with `adelay="60"`.

## Accessible editor additions

Scenes made of steps (see `src/renderer/accessible/editModel.ts`) are saved as
one ordinary scene per step. The first of those scenes has an `a11yscene`
attribute (base64 JSON of the steps) and the others an `a11ypart` attribute
with their number, so the accessible editor can show them as one scene again.
The Flash editor opened such a video correctly, and the Flash player played it
(walk, angry line while pointing, pause, run back), checked 2026-11-12.

Character catalog for the accessible editor: stock character creator
characters are in `resources/static/characters/index.json` (by studio theme);
a character's body type is the `bodyshape` component in its XML; its actions
and expressions are in `store/.../cc_store/{cc theme}/cc_theme.xml`
(`<bodyshape>` -> `<action enable="Y">`, and `<facial>`).

## Still to observe

Props added by hand, music and sound effect tracks, speech bubbles, scene
transitions, camera zoom/pan, enter/exit effects, stock (non character
creator) characters, more than one voice line, uploaded voice files.
