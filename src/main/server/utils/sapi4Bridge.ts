/*
SAPI 4 bridge
 SAPI 4 is 32-bit COM only and has no usable automation object, so it can't be
 reached from Electron's 64-bit main process directly. this program is compiled
 with the 32-bit .NET Framework compiler on first use (see sapi.ts), then used
 as a small command line tool:

   sapi4bridge.exe list
   sapi4bridge.exe speak <mode guid> <text base64> <output wav base64> [tagged]

 "list" prints base64-encoded JSON; "speak" writes a wav file. both use the
 documented SAPI 4 interfaces (ITTSEnumW, ITTSCentralW and IAudioFile), so the
 bridge only has to work with the SAPI 4 runtime, not with a particular voice.
 the engine reports progress through an ITTSNotifySink. a managed object can't
 be handed to it: the engine skips the query interface call and jumps straight
 into the vtable, which crashes the process. the sink is built by hand instead,
 as a native object whose vtable holds stdcall thunks.
*/

export default String.raw`
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct LANGUAGEW
{
	public ushort LanguageID;
	[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)]
	public string szDialect;
}

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct TTSMODEINFOW
{
	public Guid gEngineID;
	[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 262)]
	public string szMfgName;
	[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 262)]
	public string szProductName;
	public Guid gModeID;
	[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 262)]
	public string szModeName;
	public LANGUAGEW language;
	[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 262)]
	public string szSpeaker;
	[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 262)]
	public string szStyle;
	public ushort wGender;
	public ushort wAge;
	public uint dwFeatures;
	public uint dwInterfaces;
	public uint dwEngineFeatures;
}

[StructLayout(LayoutKind.Sequential)]
public struct SDATA
{
	public IntPtr pData;
	public uint dwSize;
}

[StructLayout(LayoutKind.Sequential)]
public struct FILETIME
{
	public uint dwLowDateTime;
	public uint dwHighDateTime;
}

[StructLayout(LayoutKind.Sequential)]
public struct MSG
{
	public IntPtr hwnd;
	public uint message;
	public IntPtr wParam;
	public IntPtr lParam;
	public uint time;
	public int ptX;
	public int ptY;
}

[ComImport, Guid("6B837B20-4A47-101B-931A-00AA0047BA4F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface ITTSEnumW
{
	[PreserveSig] int Next(uint celt, out TTSMODEINFOW rgelt, IntPtr pceltFetched);
	[PreserveSig] int Skip(uint celt);
	[PreserveSig] int Reset();
	[PreserveSig] int Clone(out ITTSEnumW clone);
	[PreserveSig] int Select(Guid gModeID, out ITTSCentralW central, IntPtr audioDest);
}

[ComImport, Guid("28016060-4A47-101B-931A-00AA0047BA4F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface ITTSCentralW
{
	[PreserveSig] int Inject([MarshalAs(UnmanagedType.LPWStr)] string pszTag);
	[PreserveSig] int ModeGet(out TTSMODEINFOW info);
	[PreserveSig] int Phoneme(int charset, uint flags, SDATA data, ref SDATA phoneme);
	[PreserveSig] int PosnGet(out ulong pos);
	[PreserveSig] int TextData(int charset, uint flags, SDATA data, IntPtr notify, Guid iid);
	[PreserveSig] int ToFileTime(ref ulong time, out FILETIME ft);
	[PreserveSig] int AudioPause();
	[PreserveSig] int AudioResume();
	[PreserveSig] int AudioReset();
	[PreserveSig] int Register(IntPtr notify, Guid iid, out uint key);
	[PreserveSig] int UnRegister(uint key);
}

[ComImport, Guid("FD7C2320-3D6D-11b9-C000-FED6CBA3B1A9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioFile
{
	[PreserveSig] int Register(IntPtr notify);
	[PreserveSig] int Set([MarshalAs(UnmanagedType.LPWStr)] string file, uint id);
	[PreserveSig] int Add([MarshalAs(UnmanagedType.LPWStr)] string file, uint id);
	[PreserveSig] int Flush();
	[PreserveSig] int RealTimeSet(ushort realTime);
	[PreserveSig] int RealTimeGet(out ushort realTime);
}

[ComImport, Guid("D67C0280-C743-11cd-80E5-00AA003E4B50")]
public class TTSEnumerator
{
}

[ComImport, Guid("D4623720-E4B9-11cf-8D56-00A0C9034A7E")]
public class AudioDestFile
{
}

/* the engine's progress reports, as a hand-built native COM object */
public static class NotifySink
{
	[UnmanagedFunctionPointer(CallingConvention.StdCall)]
	delegate int QueryInterfaceFn(IntPtr self, IntPtr riid, out IntPtr ppv);
	[UnmanagedFunctionPointer(CallingConvention.StdCall)]
	delegate uint AddRefFn(IntPtr self);
	[UnmanagedFunctionPointer(CallingConvention.StdCall)]
	delegate uint ReleaseFn(IntPtr self);
	[UnmanagedFunctionPointer(CallingConvention.StdCall)]
	delegate int AttribChangedFn(IntPtr self, uint attribute);
	[UnmanagedFunctionPointer(CallingConvention.StdCall)]
	delegate int TimeFn(IntPtr self, ulong time);
	[UnmanagedFunctionPointer(CallingConvention.StdCall)]
	delegate int VisualFn(IntPtr self, ulong time, char ipaPhoneme, char enginePhoneme, uint hints, IntPtr mouth);

	const int E_NOINTERFACE = unchecked((int)0x80004002);
	public static readonly Guid IID = new Guid("C0FA8F40-4A46-101B-931A-00AA0047BA4F");
	static readonly Guid IID_IUnknown = new Guid("00000000-0000-0000-c000-000000000046");

	// the delegates have to outlive the object, or the engine calls freed thunks
	static readonly QueryInterfaceFn queryInterface = QueryInterface;
	static readonly AddRefFn addRef = AddRef;
	static readonly ReleaseFn release = Release;
	static readonly AttribChangedFn attribChanged = AttribChanged;
	static readonly TimeFn audioStart = AudioStart;
	static readonly TimeFn audioStop = AudioStop;
	static readonly VisualFn visual = Visual;

	public static volatile bool Done;

	/** a voice line is one run of this program, so the object is never freed:
	 * the engine can still call it while it is being shut down, and a late
	 * call into freed memory would crash a run that already made audio */
	public static IntPtr Create()
	{
		IntPtr[] slots = new IntPtr[] {
			Marshal.GetFunctionPointerForDelegate(queryInterface),
			Marshal.GetFunctionPointerForDelegate(addRef),
			Marshal.GetFunctionPointerForDelegate(release),
			Marshal.GetFunctionPointerForDelegate(attribChanged),
			Marshal.GetFunctionPointerForDelegate(audioStart),
			Marshal.GetFunctionPointerForDelegate(audioStop),
			Marshal.GetFunctionPointerForDelegate(visual),
		};
		IntPtr vtable = Marshal.AllocHGlobal(slots.Length * IntPtr.Size);
		for (int i = 0; i < slots.Length; i++) Marshal.WriteIntPtr(vtable, i * IntPtr.Size, slots[i]);
		IntPtr instance = Marshal.AllocHGlobal(IntPtr.Size);
		Marshal.WriteIntPtr(instance, 0, vtable);
		return instance;
	}

	static int QueryInterface(IntPtr self, IntPtr riid, out IntPtr ppv)
	{
		Guid iid = (Guid)Marshal.PtrToStructure(riid, typeof(Guid));
		if (iid == IID_IUnknown || iid == IID)
		{
			ppv = self;
			return 0;
		}
		ppv = IntPtr.Zero;
		return E_NOINTERFACE;
	}

	static uint AddRef(IntPtr self) { return 1; }
	static uint Release(IntPtr self) { return 1; }

	static int AttribChanged(IntPtr self, uint attribute) { return 0; }

	static int AudioStart(IntPtr self, ulong time) { return 0; }

	static int AudioStop(IntPtr self, ulong time)
	{
		Done = true;
		return 0;
	}

	static int Visual(IntPtr self, ulong time, char ipaPhoneme, char enginePhoneme, uint hints, IntPtr mouth)
	{
		return 0;
	}
}

public static class Native
{
	[DllImport("ole32.dll")]
	public static extern int CoInitializeEx(IntPtr reserved, uint coInit);
	[DllImport("ole32.dll")]
	public static extern void CoUninitialize();
	[DllImport("user32.dll")]
	public static extern bool PeekMessage(out MSG msg, IntPtr hwnd, uint filterMin, uint filterMax, uint remove);
	[DllImport("user32.dll")]
	public static extern bool TranslateMessage(ref MSG msg);
	[DllImport("user32.dll")]
	public static extern IntPtr DispatchMessage(ref MSG msg);
}

public static class Program
{
	static readonly Guid BufferNotifyIid = new Guid("E4963D40-C743-11cd-80E5-00AA003E4B50");
	const int CHARSET_TEXT = 0;
	const uint TTSDATAFLAG_NONE = 0;
	// the line may contain SAPI 4 tags like \spd=245\; the engine has to
	// parse them instead of reading them out as words
	const uint TTSDATAFLAG_TAGGED = 1;

	static string J(string value)
	{
		if (value == null) return "\"\"";
		var b = new StringBuilder("\"");
		foreach (char c in value)
		{
			switch (c)
			{
				case '"': b.Append("\\\""); break;
				case '\\': b.Append("\\\\"); break;
				case '\b': b.Append("\\b"); break;
				case '\f': b.Append("\\f"); break;
				case '\n': b.Append("\\n"); break;
				case '\r': b.Append("\\r"); break;
				case '\t': b.Append("\\t"); break;
				default:
					if (c < 32) b.Append("\\u").Append(((int)c).ToString("x4"));
					else b.Append(c);
					break;
			}
		}
		return b.Append('"').ToString();
	}

	static List<TTSMODEINFOW> Enumerate()
	{
		var list = new List<TTSMODEINFOW>();
		var enumerator = (ITTSEnumW)(object)new TTSEnumerator();
		try
		{
			TTSMODEINFOW info;
			while (enumerator.Next(1, out info, IntPtr.Zero) == 0)
			{
				list.Add(info);
			}
		}
		finally
		{
			Marshal.ReleaseComObject(enumerator);
		}
		return list;
	}

	static string ModeJson(TTSMODEINFOW info)
	{
		string name = (info.szModeName ?? "").Trim();
		if (name.Length == 0) name = (info.szSpeaker ?? "").Trim();
		if (name.Length == 0) name = "SAPI 4 voice";
		string language = "";
		string languageName = "";
		try
		{
			var culture = CultureInfo.GetCultureInfo((int)info.language.LanguageID);
			language = culture.Name;
			languageName = culture.DisplayName;
		}
		catch
		{
		}
		string dialect = (info.language.szDialect ?? "").Trim();
		if (dialect.Length > 0) languageName = dialect;
		if (language.Length == 0) language = info.language.LanguageID.ToString(CultureInfo.InvariantCulture);
		if (languageName.Length == 0) languageName = language;
		string gender = info.wGender == 1 ? "female" : info.wGender == 2 ? "male" : "";
		return "{\"guid\":" + J(info.gModeID.ToString()) +
			",\"name\":" + J(name) +
			",\"speaker\":" + J((info.szSpeaker ?? "").Trim()) +
			",\"language\":" + J(language) +
			",\"languageName\":" + J(languageName) +
			",\"gender\":" + J(gender) + "}";
	}

	static int List()
	{
		var modes = Enumerate();
		var parts = new List<string>();
		foreach (var mode in modes) parts.Add(ModeJson(mode));
		string json = "[" + string.Join(",", parts.ToArray()) + "]";
		Console.Out.Write(Convert.ToBase64String(Encoding.UTF8.GetBytes(json)));
		return 0;
	}

	static int Speak(Guid mode, string text, string file, bool tagged)
	{
		var enumerator = (ITTSEnumW)(object)new TTSEnumerator();
		var audio = (IAudioFile)(object)new AudioDestFile();
		ITTSCentralW central = null;
		IntPtr audioUnknown = IntPtr.Zero;
		IntPtr sink = IntPtr.Zero;
		IntPtr textPointer = IntPtr.Zero;
		uint key = 0;
		try
		{
			audio.RealTimeSet(0xffff);
			audioUnknown = Marshal.GetIUnknownForObject(audio);
			int hr = enumerator.Select(mode, out central, audioUnknown);
			if (hr != 0 || central == null) throw new Exception("could not start the voice (0x" + hr.ToString("x8") + ")");

			NotifySink.Done = false;
			sink = NotifySink.Create();
			hr = central.Register(sink, NotifySink.IID, out key);
			if (hr != 0) throw new Exception("could not wait for the speech to finish (0x" + hr.ToString("x8") + ")");

			// the output file is chosen after the voice is selected: picking it
			// first leaves the engine writing to a destination that isn't ready
			hr = audio.Set(file, 1);
			if (hr != 0) throw new Exception("could not open the output file (0x" + hr.ToString("x8") + ")");

			textPointer = Marshal.StringToHGlobalUni(text);
			var data = new SDATA();
			data.pData = textPointer;
			data.dwSize = (uint)((text.Length + 1) * 2);

			central.AudioReset();
			hr = central.TextData(CHARSET_TEXT, tagged ? TTSDATAFLAG_TAGGED : TTSDATAFLAG_NONE, data, IntPtr.Zero, BufferNotifyIid);
			if (hr != 0) throw new Exception("the voice could not say the text (0x" + hr.ToString("x8") + ")");

			// the engine does its work from window messages, so they have to be
			// pumped until it says the audio is done
			int started = Environment.TickCount;
			while (!NotifySink.Done)
			{
				MSG msg;
				while (Native.PeekMessage(out msg, IntPtr.Zero, 0, 0, 1))
				{
					Native.TranslateMessage(ref msg);
					Native.DispatchMessage(ref msg);
				}
				if (Environment.TickCount - started > 100000) throw new Exception("the voice took too long");
				Thread.Sleep(5);
			}
			// the file destination writes the rest just after the last audio event,
			// so flush until the file stops growing
			long lastSize = -1;
			for (int i = 0; i < 40; i++)
			{
				audio.Flush();
				long size = File.Exists(file) ? new FileInfo(file).Length : 0;
				if (size == lastSize) break;
				lastSize = size;
				Thread.Sleep(25);
			}
			return 0;
		}
		finally
		{
			if (key != 0 && central != null)
			{
				try { central.UnRegister(key); } catch { }
			}
			if (central != null) Marshal.ReleaseComObject(central);
			if (audioUnknown != IntPtr.Zero) Marshal.Release(audioUnknown);
			Marshal.ReleaseComObject(audio);
			Marshal.ReleaseComObject(enumerator);
			if (textPointer != IntPtr.Zero) Marshal.FreeHGlobal(textPointer);
		}
	}

	static int Fail(string message)
	{
		Console.Error.WriteLine(message);
		return 1;
	}

	[STAThread]
	public static int Main(string[] args)
	{
		int hr = Native.CoInitializeEx(IntPtr.Zero, 2);
		if (hr < 0) return Fail("COM could not start (0x" + hr.ToString("x8") + ")");
		try
		{
			if (args.Length == 1 && args[0] == "list") return List();
			if ((args.Length == 4 || (args.Length == 5 && args[4] == "tagged")) && args[0] == "speak")
			{
				string text = Encoding.UTF8.GetString(Convert.FromBase64String(args[2]));
				string file = Encoding.UTF8.GetString(Convert.FromBase64String(args[3]));
				return Speak(new Guid(args[1]), text, file, args.Length == 5);
			}
			return Fail("unknown command");
		}
		catch (Exception e)
		{
			return Fail(e.Message);
		}
		finally
		{
			Native.CoUninitialize();
		}
	}
}
`;
