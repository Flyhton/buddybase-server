#include <windows.h>

int WINAPI WinMain(HINSTANCE hInstance, HINSTANCE hPrevInstance, LPSTR lpCmdLine, int nShowCmd) {
  (void)hInstance;
  (void)hPrevInstance;
  (void)lpCmdLine;
  (void)nShowCmd;
  ShellExecuteA(NULL, "open", "http://178.254.25.168:5173", NULL, NULL, SW_SHOWNORMAL);
  return 0;
}
