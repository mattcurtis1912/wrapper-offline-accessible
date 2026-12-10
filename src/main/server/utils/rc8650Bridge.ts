/*
RC8650 bridge
 the RC8650 voices come from librc8650 (https://github.com/guilevi/librc8650),
 which runs the DoubleTalk RC8650 chip's own firmware on an emulated CPU. the
 library is GPL-3.0, so it's never loaded into the app itself: this small
 program is compiled with the .NET Framework compiler on first use (see
 rc8650.ts) and run as a separate command line tool:

   rc8650bridge.exe list  <dll> <firmware>
   rc8650bridge.exe speak <dll> <firmware> <voice> <text base64> <output wav base64>

 "list" prints base64-encoded JSON describing the chip and its voices; "speak"
 writes a 16-bit mono wav at the chip's own sample rate. the firmware is RC
 Systems' copyrighted code and is never shipped: it's a .srec or .srec.gz file
 the user supplies. it's read here and handed to the library from memory, so
 the path may hold any characters and gzipped images need no unpacking first.
*/

export default String.raw`
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Text;

static class Native
{
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
	public static extern IntPtr LoadLibraryW(string path);

	// the library is loaded by full path first (LoadLibraryW), so these
	// resolve to that module rather than being searched for
	const string Lib = "rc8650_64.dll";

	[DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
	public static extern IntPtr rc8650_new_from_memory(byte[] srec, UIntPtr len, out IntPtr err);
	[DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
	public static extern void rc8650_free(IntPtr e);
	[DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
	public static extern void rc8650_say(IntPtr e, byte[] text);
	[DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
	public static extern void rc8650_set_status_messages(IntPtr e, int on);
	[DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
	public static extern UIntPtr rc8650_read_s16(IntPtr e, short[] pcm, UIntPtr max, out int done);
	[DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
	public static extern uint rc8650_sample_rate();
	[DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
	public static extern int rc8650_get_profile(IntPtr e, IntPtr profile);
}

static class Bridge
{
	// rc8650_profile (rc8650.h): twelve unsigned ints, then 32 voice name
	// pointers, 32 eight-byte presets and 64 eight-byte rate rungs
	const int OFF_CHIP = 0, OFF_VERSION = 4, OFF_MODEL = 8, OFF_VOICES = 20, OFF_POR = 44, OFF_NAMES = 48;
	const int PROFILE_SIZE = 48 + 32 * 8 + 32 * 8 + 64 * 8;
	// Protocol Options Register bit 0: the chip reports when speech starts and
	// stops, so an utterance ends on the chip's word rather than on a guess
	const int STM = 1;

	static string FromBase64(string s)
	{
		return Encoding.UTF8.GetString(Convert.FromBase64String(s));
	}

	static void Fail(string message)
	{
		Console.Error.Write(message);
		Environment.Exit(1);
	}

	static byte[] ReadFirmware(string path)
	{
		byte[] data = File.ReadAllBytes(path);
		if (data.Length > 2 && data[0] == 0x1f && data[1] == 0x8b) {
			using (var input = new GZipStream(new MemoryStream(data), CompressionMode.Decompress))
			using (var output = new MemoryStream()) {
				input.CopyTo(output);
				data = output.ToArray();
			}
		}
		return data;
	}

	static IntPtr Boot(string dll, string firmware)
	{
		if (Native.LoadLibraryW(dll) == IntPtr.Zero) {
			Fail("The RC8650 library couldn't be loaded (Windows error " + Marshal.GetLastWin32Error() + ").");
		}
		byte[] srec = ReadFirmware(firmware);
		IntPtr err;
		IntPtr e = Native.rc8650_new_from_memory(srec, (UIntPtr)srec.Length, out err);
		if (e == IntPtr.Zero) {
			string msg = err != IntPtr.Zero ? Marshal.PtrToStringAnsi(err) : null;
			Fail("The RC8650 firmware couldn't be started: " + (msg ?? "it isn't a firmware image the library knows."));
		}
		return e;
	}

	class Profile
	{
		public uint Chip, Version, Model, Voices, Por;
		public List<string> Names = new List<string>();
	}

	static Profile ReadProfile(IntPtr e)
	{
		IntPtr buf = Marshal.AllocHGlobal(PROFILE_SIZE + 64);
		try {
			for (int i = 0; i < PROFILE_SIZE + 64; i++) Marshal.WriteByte(buf, i, 0);
			if (Native.rc8650_get_profile(e, buf) != 0) Fail("The RC8650 chip didn't answer.");
			var p = new Profile();
			p.Chip = (uint)Marshal.ReadInt32(buf, OFF_CHIP);
			p.Version = (uint)Marshal.ReadInt32(buf, OFF_VERSION);
			p.Model = (uint)Marshal.ReadInt32(buf, OFF_MODEL);
			p.Voices = Math.Min(32u, (uint)Marshal.ReadInt32(buf, OFF_VOICES));
			p.Por = (uint)Marshal.ReadInt32(buf, OFF_POR);
			for (int i = 0; i < p.Voices; i++) {
				IntPtr name = Marshal.ReadIntPtr(buf, OFF_NAMES + i * IntPtr.Size);
				string s = name != IntPtr.Zero ? Marshal.PtrToStringAnsi(name) : null;
				p.Names.Add(string.IsNullOrEmpty(s) ? "Voice " + i : s);
			}
			return p;
		} finally {
			Marshal.FreeHGlobal(buf);
		}
	}

	static string Json(string s)
	{
		var b = new StringBuilder("\"");
		foreach (char c in s) {
			if (c == '"' || c == '\\') b.Append('\\').Append(c);
			else if (c < 0x20) b.AppendFormat("\\u{0:x4}", (int)c);
			else b.Append(c);
		}
		return b.Append('"').ToString();
	}

	/// the chip reads 7-bit ASCII: accents are dropped from letters, control
	/// characters (which would be chip commands) and anything else become spaces
	static byte[] ChipText(string text)
	{
		string d = text.Normalize(NormalizationForm.FormD);
		var b = new StringBuilder();
		foreach (char c in d) {
			UnicodeCategory cat = CharUnicodeInfo.GetUnicodeCategory(c);
			if (cat == UnicodeCategory.NonSpacingMark) continue;
			if (c == '‘' || c == '’') b.Append('\'');
			else if (c == '“' || c == '”') b.Append('"');
			else if (c == '–' || c == '—') b.Append(", ");
			else if (c == '…') b.Append("...");
			else if (c < 0x20 || c > 0x7e) b.Append(' ');
			else b.Append(c);
		}
		return Encoding.ASCII.GetBytes(b.ToString());
	}

	static void List(string dll, string firmware)
	{
		IntPtr e = Boot(dll, firmware);
		Profile p = ReadProfile(e);
		var b = new StringBuilder();
		b.Append("{\"chip\":").Append(p.Chip)
			.Append(",\"version\":\"").Append((p.Version >> 8).ToString("x")).Append('.').Append((p.Version & 0xff).ToString("x2")).Append('"')
			.Append(",\"model\":").Append(p.Model)
			.Append(",\"voices\":[");
		for (int i = 0; i < p.Names.Count; i++) {
			if (i > 0) b.Append(',');
			b.Append(Json(p.Names[i]));
		}
		b.Append("]}");
		Native.rc8650_free(e);
		Console.Out.Write(Convert.ToBase64String(Encoding.UTF8.GetBytes(b.ToString())));
	}

	static void Speak(string dll, string firmware, int voice, string text, string outPath)
	{
		IntPtr e = Boot(dll, firmware);
		Profile p = ReadProfile(e);
		if (voice < 0 || voice >= p.Voices) Fail("That RC8650 voice doesn't exist.");
		Native.rc8650_set_status_messages(e, 1);

		// the Protocol Options Register goes first (as the chip powered up, plus
		// STM), then the voice, which loads that voice's own settings
		var cmd = new List<byte>();
		cmd.AddRange(Encoding.ASCII.GetBytes("\x01" + (p.Por | STM) + "G\x01" + voice + "O"));
		cmd.AddRange(ChipText(text));
		cmd.Add(0);
		Native.rc8650_say(e, cmd.ToArray());

		var samples = new List<short>();
		var buf = new short[4096];
		// a read that returns nothing is the end; short reads are normal
		while (true) {
			int done;
			int n = (int)(uint)Native.rc8650_read_s16(e, buf, (UIntPtr)buf.Length, out done);
			if (n <= 0) break;
			for (int i = 0; i < n; i++) samples.Add(buf[i]);
			// about ten minutes at the chip's rate: never loop forever
			if (samples.Count > 6000000) break;
		}
		Native.rc8650_free(e);
		if (samples.Count == 0) Fail("The RC8650 made no sound for that text.");
		WriteWav(outPath, samples, (int)Native.rc8650_sample_rate());
	}

	static void WriteWav(string path, List<short> samples, int rate)
	{
		using (var w = new BinaryWriter(File.Create(path))) {
			int bytes = samples.Count * 2;
			w.Write(Encoding.ASCII.GetBytes("RIFF"));
			w.Write(36 + bytes);
			w.Write(Encoding.ASCII.GetBytes("WAVEfmt "));
			w.Write(16);
			w.Write((short)1);
			w.Write((short)1);
			w.Write(rate);
			w.Write(rate * 2);
			w.Write((short)2);
			w.Write((short)16);
			w.Write(Encoding.ASCII.GetBytes("data"));
			w.Write(bytes);
			foreach (short s in samples) w.Write(s);
		}
	}

	static int Main(string[] args)
	{
		try {
			if (args.Length == 3 && args[0] == "list") {
				List(args[1], args[2]);
				return 0;
			}
			if (args.Length == 6 && args[0] == "speak") {
				Speak(args[1], args[2], int.Parse(args[3], CultureInfo.InvariantCulture), FromBase64(args[4]), FromBase64(args[5]));
				return 0;
			}
			Console.Error.Write("usage: rc8650bridge list <dll> <firmware> | speak <dll> <firmware> <voice> <text base64> <wav base64>");
			return 2;
		} catch (Exception ex) {
			Console.Error.Write(ex.Message);
			return 1;
		}
	}
}
`;
