param([Parameter(Mandatory=$true)][string]$Entry)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..')).TrimEnd('\')
$entryPath = [IO.Path]::GetFullPath($Entry)
if (-not $entryPath.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetExtension($entryPath) -ne '.mjs') { throw 'Only a workspace-owned Node entry point can be supervised.' }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class HotelOSDemoJob {
  [StructLayout(LayoutKind.Sequential)] public struct Limits {
    public long ProcessTime, JobTime; public uint Flags; public UIntPtr MinWorkingSet, MaxWorkingSet;
    public uint ActiveProcesses; public UIntPtr Affinity; public uint Priority, Scheduling;
  }
  [StructLayout(LayoutKind.Sequential)] public struct Counters { public ulong A,B,C,D,E,F; }
  [StructLayout(LayoutKind.Sequential)] public struct Extended {
    public Limits Basic; public Counters IO; public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr CreateJobObject(IntPtr attributes, string name);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetInformationJobObject(IntPtr job, int type, IntPtr data, uint length);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr value);
}
'@
$job = [HotelOSDemoJob]::CreateJobObject([IntPtr]::Zero, $null)
if ($job -eq [IntPtr]::Zero) { throw 'Cannot create the private demo process job.' }
$child = $null
try {
  $limits = New-Object HotelOSDemoJob+Extended
  $basic = New-Object HotelOSDemoJob+Limits
  $basic.Flags = 0x2000 # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
  $limits.Basic = $basic
  $size = [Runtime.InteropServices.Marshal]::SizeOf($limits)
  $memory = [Runtime.InteropServices.Marshal]::AllocHGlobal($size)
  try {
    [Runtime.InteropServices.Marshal]::StructureToPtr($limits, $memory, $false)
    if (-not [HotelOSDemoJob]::SetInformationJobObject($job, 9, $memory, $size)) { throw 'Cannot configure the private demo process job.' }
  } finally { [Runtime.InteropServices.Marshal]::FreeHGlobal($memory) }
  $info = New-Object Diagnostics.ProcessStartInfo
  $info.FileName = (Get-Command node.exe -ErrorAction Stop).Source
  $info.Arguments = '"' + $entryPath + '"'
  $info.WorkingDirectory = $root
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $child = [Diagnostics.Process]::Start($info)
  if (-not [HotelOSDemoJob]::AssignProcessToJobObject($job, $child.Handle)) {
    $child.Kill()
    throw 'Cannot assign the private demo process job; no unmanaged demo was allowed.'
  }
  # Drain output. Service logs are sanitized by the Node manager, not by the shell.
  $out = $child.StandardOutput.ReadToEndAsync()
  $err = $child.StandardError.ReadToEndAsync()
  $child.WaitForExit()
  $code = $child.ExitCode
} finally {
  # A crash/closure of this supervisor also closes the OS handle and terminates
  # only this job's inherited descendants, including an orphaned connector.
  [void][HotelOSDemoJob]::CloseHandle($job)
  if ($child) { $child.Dispose() }
}
exit $code
