param([int]$AppPid,[string]$Path,[switch]$Act,[switch]$Cancel)
Add-Type @'
using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;
public class W{
 public delegate bool EP(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]public static extern bool EnumWindows(EP p,IntPtr l);
 [DllImport("user32.dll")]public static extern bool EnumChildWindows(IntPtr h,EP p,IntPtr l);
 [DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetClassName(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")]public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")]public static extern int GetDlgCtrlID(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr SendMessage(IntPtr h,int m,IntPtr w,string l);
 [DllImport("user32.dll")]public static extern IntPtr SendMessage(IntPtr h,int m,IntPtr w,IntPtr l);
 public static string Cls(IntPtr h){var s=new StringBuilder(256);GetClassName(h,s,256);return s.ToString();}
 public static string Txt(IntPtr h){var s=new StringBuilder(512);GetWindowText(h,s,512);return s.ToString();}
 public static List<IntPtr> Dialogs(uint pid){var r=new List<IntPtr>();EnumWindows((h,l)=>{uint p;GetWindowThreadProcessId(h,out p);if(p==pid&&IsWindowVisible(h)&&Cls(h)=="#32770")r.Add(h);return true;},IntPtr.Zero);return r;}
 public static List<IntPtr> Kids(IntPtr d){var r=new List<IntPtr>();EnumChildWindows(d,(h,l)=>{r.Add(h);return true;},IntPtr.Zero);return r;}
}
'@
$dlg=$null
for($i=0;$i -lt 2000 -and -not $dlg;$i++){ $d=@(); foreach($q in (Get-Process RisuTanium -EA SilentlyContinue)){ $d+=[W]::Dialogs([uint32]$q.Id) }; if($d.Count){$dlg=$d[0]} else {Start-Sleep -Milliseconds 300} }
if(-not $dlg){ 'NO DIALOG FOUND (visible #32770 of pid)'; exit 3 }
"DIALOG title=[$([W]::Txt($dlg))] "
$edit=$null;$ok=$null
foreach($k in [W]::Kids($dlg)){ $c=[W]::Cls($k); $id=[W]::GetDlgCtrlID($k)
  if($c -eq 'Button' -and ($id -eq 1 -or $id -eq 2)){ "BUTTON id=$id text=[$([W]::Txt($k))]"; if($id -eq 1){$ok=$k}; if($id -eq 2){$cbtn=$k} }
  if($c -eq 'Edit' -and -not $edit){$edit=$k; "EDIT id=$id"} }
if($Cancel){ [void][W]::SendMessage($cbtn,0x00F5,[IntPtr]::Zero,[IntPtr]::Zero); "CANCELLED"; exit 0 }
if($Act){
  if(-not $edit -or -not $ok){ 'MISSING edit/ok; pressing nothing'; exit 4 }
  [void][W]::SendMessage($edit,0x000C,[IntPtr]::Zero,$Path)   # WM_SETTEXT
  Start-Sleep -Milliseconds 500
  [void][W]::SendMessage($ok,0x00F5,[IntPtr]::Zero,[IntPtr]::Zero)  # BM_CLICK
  "ACTED path=$Path"
}





