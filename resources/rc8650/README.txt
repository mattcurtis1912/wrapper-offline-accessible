RC8650 voices (librc8650)
=========================

rc8650_64.dll is librc8650 version 0.4.0, by guilevi, unchanged from its
official Windows release:

  https://github.com/guilevi/librc8650/releases/tag/v0.4.0
  (librc8650-0.4.0-windows.zip)

It emulates the DoubleTalk RC8650 speech chip by running the chip's own
firmware on a simulated Renesas M16C processor.

License
-------
librc8650 is licensed under the GNU General Public License, version 3 or later
(GPL-3.0-or-later), because its emulator core comes from GDB's sim/m32c. The
full license is in LICENSE, next to this file.

The source code for this exact version is at:

  https://github.com/guilevi/librc8650/tree/v0.4.0

The emulator core is rebuilt from GDB 14.2 (https://ftp.gnu.org/gnu/gdb/gdb-14.2.tar.xz)
with sim/rc865x-sim.patch from that source. A copy of the librc8650 source is
also attached to each Wrapper: Offline Accessible release that includes this
library.

How Wrapper: Offline Accessible uses it
---------------------------------------
The library is never loaded into Wrapper: Offline Accessible itself. The app
runs a separate helper program (rc8650bridge.exe, compiled on your computer
the first time it's needed) that loads this DLL, and the two only exchange
text and audio files. The rest of Wrapper: Offline Accessible stays under its
own licenses.

Firmware
--------
The RC8650 firmware is RC Systems' copyrighted code and is NOT included.
You need your own firmware image (a .srec or .srec.gz file). Add it from the
accessible video editor by choosing RC8650 as the voice engine. If you already
set up the RC8650 NVDA add-on, its firmware is found and used automatically.
