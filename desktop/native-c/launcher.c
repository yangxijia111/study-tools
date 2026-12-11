#define _WIN32_WINNT 0x0600
#include <windows.h>
#include <sddl.h>
#include <aclapi.h>
#include <stdio.h>

#define MEMORY_LIMIT ((SIZE_T)256 * 1024 * 1024)
#define OUTPUT_LIMIT ((DWORD)128 * 1024)
#define EXIT_OUTPUT_LIMIT 20
#define EXIT_MEMORY_LIMIT 21
#define EXIT_PROCESS_LIMIT 22
#define EXIT_MONITOR_ERROR 23

/* The child only receives the pipe writer, never the output file handle. */
static DWORD drain_output(HANDLE pipe, HANDLE file, DWORD *total) {
  char buffer[8192];
  for (;;) {
    DWORD available = 0, received = 0, written = 0;
    if (!PeekNamedPipe(pipe, NULL, 0, NULL, &available, NULL))
      return GetLastError() == ERROR_BROKEN_PIPE ? 0 : EXIT_MONITOR_ERROR;
    if (!available) return 0;
    DWORD wanted = available < sizeof(buffer) ? available : (DWORD)sizeof(buffer);
    if (!ReadFile(pipe, buffer, wanted, &received, NULL) || !received) return EXIT_MONITOR_ERROR;
    DWORD remaining = OUTPUT_LIMIT - *total;
    DWORD keep = received < remaining ? received : remaining;
    if (keep && (!WriteFile(file, buffer, keep, &written, NULL) || written != keep)) return EXIT_MONITOR_ERROR;
    *total += keep;
    if (received > keep) return EXIT_OUTPUT_LIMIT;
  }
}

static DWORD job_violation(HANDLE port) {
  DWORD message; ULONG_PTR key; LPOVERLAPPED value;
  while (GetQueuedCompletionStatus(port, &message, &key, &value, 0)) {
    if (message == JOB_OBJECT_MSG_PROCESS_MEMORY_LIMIT || message == JOB_OBJECT_MSG_JOB_MEMORY_LIMIT) return EXIT_MEMORY_LIMIT;
    if (message == JOB_OBJECT_MSG_ACTIVE_PROCESS_LIMIT) return EXIT_PROCESS_LIMIT;
  }
  return GetLastError() == WAIT_TIMEOUT ? 0 : EXIT_MONITOR_ERROR;
}

static void report_limit(DWORD code) {
  const char *reason = code == 10 ? "timeout" : code == EXIT_OUTPUT_LIMIT ? "output-limit" :
    code == EXIT_MEMORY_LIMIT ? "memory-limit" : code == EXIT_PROCESS_LIMIT ? "process-limit" : "launcher-error";
  fprintf(stderr, "NATIVE_LIMIT:%s\n", reason);
  fflush(stderr);
}

static int launcher_error(int code) {
  report_limit(EXIT_MONITOR_ERROR);
  return code;
}

int wmain(int argc, wchar_t **argv) {
  if (argc < 2 || argc > 3) return launcher_error(2);
  DWORD timeout = argc == 3 ? (DWORD)_wtoi(argv[2]) : 15000;
  if (timeout < 100 || timeout > 60000) return launcher_error(2);
  HANDLE base = NULL, restricted = NULL; PSID sid = NULL;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_DUPLICATE|TOKEN_ASSIGN_PRIMARY|TOKEN_QUERY|TOKEN_ADJUST_DEFAULT, &base)) return launcher_error(3);
  if (!ConvertStringSidToSidW(L"S-1-5-21-424242-313131-123456-1234", &sid)) return launcher_error(4);
  SID_AND_ATTRIBUTES restrictSid = { sid, 0 };
  DWORD userBytes = 0, groupBytes = 0;
  GetTokenInformation(base, TokenUser, NULL, 0, &userBytes); GetTokenInformation(base, TokenGroups, NULL, 0, &groupBytes);
  PTOKEN_USER user = HeapAlloc(GetProcessHeap(), 0, userBytes);
  PTOKEN_GROUPS groups = HeapAlloc(GetProcessHeap(), 0, groupBytes);
  if (!user || !groups || !GetTokenInformation(base, TokenUser, user, userBytes, &userBytes) || !GetTokenInformation(base, TokenGroups, groups, groupBytes, &groupBytes)) return launcher_error(18);
  SID_AND_ATTRIBUTES disabled[64]; DWORD disabledCount = 0;
  disabled[disabledCount++] = user->User;
  for (DWORD k = 0; k < groups->GroupCount && disabledCount < 64; k++) {
    if ((groups->Groups[k].Attributes & SE_GROUP_LOGON_ID) == SE_GROUP_LOGON_ID) disabled[disabledCount++] = groups->Groups[k];
  }
  if (!CreateRestrictedToken(base, WRITE_RESTRICTED|DISABLE_MAX_PRIVILEGE, disabledCount, disabled, 0, NULL, 1, &restrictSid, &restricted)) return launcher_error(5);
  HeapFree(GetProcessHeap(), 0, user); HeapFree(GetProcessHeap(), 0, groups);
  PSID lowSid = NULL;
  if (!ConvertStringSidToSidW(L"S-1-16-4096", &lowSid)) return launcher_error(16);
  TOKEN_MANDATORY_LABEL label; ZeroMemory(&label, sizeof(label));
  label.Label.Sid = lowSid; label.Label.Attributes = SE_GROUP_INTEGRITY;
  if (!SetTokenInformation(restricted, TokenIntegrityLevel, &label, sizeof(label) + GetLengthSid(lowSid))) { printf("integrity %lu\n", GetLastError()); return launcher_error(17); }
  LocalFree(lowSid);
  wchar_t dir[MAX_PATH]; if (!GetEnvironmentVariableW(L"TEMP", dir, MAX_PATH)) return launcher_error(6);
  wchar_t cmd[2048]; _snwprintf(cmd, 2048, L"\"%ls\"", argv[1]);
  wchar_t input[MAX_PATH], output[MAX_PATH];
  _snwprintf(input, MAX_PATH, L"%ls\\stdin.txt", dir); _snwprintf(output, MAX_PATH, L"%ls\\stdout.txt", dir);
  SECURITY_ATTRIBUTES sa = { sizeof(sa), NULL, TRUE };
  HANDLE in = CreateFileW(input, GENERIC_READ, FILE_SHARE_READ, &sa, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
  HANDLE out = CreateFileW(output, GENERIC_WRITE, FILE_SHARE_READ, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
  HANDLE pipeRead = NULL, pipeWrite = NULL;
  if (in == INVALID_HANDLE_VALUE || out == INVALID_HANDLE_VALUE || !CreatePipe(&pipeRead, &pipeWrite, &sa, 8192) || !SetHandleInformation(pipeRead, HANDLE_FLAG_INHERIT, 0)) return launcher_error(11);
  SIZE_T bytes = 0; InitializeProcThreadAttributeList(NULL, 1, 0, &bytes);
  LPPROC_THREAD_ATTRIBUTE_LIST attrs = HeapAlloc(GetProcessHeap(), 0, bytes);
  if (!attrs || !InitializeProcThreadAttributeList(attrs, 1, 0, &bytes)) return launcher_error(12);
  HANDLE allowed[] = { in, pipeWrite };
  if (!UpdateProcThreadAttribute(attrs, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, allowed, sizeof(allowed), NULL, NULL)) return launcher_error(13);
  STARTUPINFOEXW si; ZeroMemory(&si, sizeof(si));
  PROCESS_INFORMATION pi = {0}; si.StartupInfo.cb = sizeof(si);
  si.StartupInfo.dwFlags = STARTF_USESTDHANDLES; si.StartupInfo.hStdInput = in; si.StartupInfo.hStdOutput = pipeWrite; si.StartupInfo.hStdError = pipeWrite; si.lpAttributeList = attrs;
  HANDLE job = CreateJobObjectW(NULL, NULL);
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits; ZeroMemory(&limits, sizeof(limits));
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_JOB_MEMORY;
  limits.BasicLimitInformation.ActiveProcessLimit = 1;
  limits.ProcessMemoryLimit = MEMORY_LIMIT;
  limits.JobMemoryLimit = MEMORY_LIMIT;
  if (!job || !SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof(limits))) return launcher_error(14);
  HANDLE port = CreateIoCompletionPort(INVALID_HANDLE_VALUE, NULL, 0, 1);
  JOBOBJECT_ASSOCIATE_COMPLETION_PORT association = {0};
  association.CompletionKey = job; association.CompletionPort = port;
  if (!port || !SetInformationJobObject(job, JobObjectAssociateCompletionPortInformation, &association, sizeof(association))) { CloseHandle(job); return launcher_error(14); }
  JOBOBJECT_BASIC_UI_RESTRICTIONS ui = {0};
  ui.UIRestrictionsClass = JOB_OBJECT_UILIMIT_HANDLES | JOB_OBJECT_UILIMIT_READCLIPBOARD | JOB_OBJECT_UILIMIT_WRITECLIPBOARD | JOB_OBJECT_UILIMIT_SYSTEMPARAMETERS | JOB_OBJECT_UILIMIT_DISPLAYSETTINGS | JOB_OBJECT_UILIMIT_GLOBALATOMS | JOB_OBJECT_UILIMIT_DESKTOP | JOB_OBJECT_UILIMIT_EXITWINDOWS;
  if (!SetInformationJobObject(job, JobObjectBasicUIRestrictions, &ui, sizeof(ui))) { CloseHandle(job); return launcher_error(19); }
  if (!CreateProcessAsUserW(restricted, argv[1], cmd, NULL, NULL, TRUE, CREATE_SUSPENDED|EXTENDED_STARTUPINFO_PRESENT, NULL, dir, &si.StartupInfo, &pi)) { printf("error %lu\n", GetLastError()); CloseHandle(job); return launcher_error(7); }
  if (!AssignProcessToJobObject(job, pi.hProcess)) { TerminateProcess(pi.hProcess, 15); CloseHandle(job); return launcher_error(15); }
  DeleteProcThreadAttributeList(attrs); HeapFree(GetProcessHeap(), 0, attrs); CloseHandle(in); CloseHandle(pipeWrite);
  printf("pid %lu\n", pi.dwProcessId); fflush(stdout);
  if (getchar() != 'g') { TerminateJobObject(job, 9); CloseHandle(job); return launcher_error(9); }
  DWORD code = 0, total = 0;
  ULONGLONG started = GetTickCount64();
  if (ResumeThread(pi.hThread) == (DWORD)-1) code = EXIT_MONITOR_ERROR;
  while (!code) {
    code = job_violation(port);
    if (!code) code = drain_output(pipeRead, out, &total);
    if (code) break;
    DWORD waited = WaitForSingleObject(pi.hProcess, 0);
    if (waited == WAIT_OBJECT_0) {
      /* Capture the final pipe bytes even when the process exits between polls. */
      code = drain_output(pipeRead, out, &total);
      if (!code) code = job_violation(port);
      if (code) break;
      if (!GetExitCodeProcess(pi.hProcess, &code)) code = EXIT_MONITOR_ERROR;
      else goto finished; /* A user return code is not a launcher limit. */
      break;
    }
    if (waited == WAIT_FAILED) { code = EXIT_MONITOR_ERROR; break; }
    if (GetTickCount64() - started >= timeout) { code = 10; break; }
    WaitForSingleObject(pi.hProcess, 10);
  }
  report_limit(code);
  TerminateJobObject(job, code);
  WaitForSingleObject(pi.hProcess, 1000);
finished:
  CloseHandle(job); CloseHandle(port); CloseHandle(pipeRead); CloseHandle(out);
  CloseHandle(pi.hThread); CloseHandle(pi.hProcess); CloseHandle(restricted); CloseHandle(base); LocalFree(sid);
  return (int)code;
}
