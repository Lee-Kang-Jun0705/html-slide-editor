// HTML 편집기 실행 아이콘의 본체: 같은 폴더의 launch.sh 를 자식으로 돌린다.
// 스크립트를 앱의 실행 파일로 직접 두면 맥이 요청 주체를 zsh 로 봐서 「데스크탑 폴더」 허용 창이 이 앱 이름으로 뜨지 않는다.
#include <libgen.h>
#include <mach-o/dyld.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
extern char **environ;
int main(int argc, char **argv) {
  char path[4096]; uint32_t n = sizeof(path);
  if (_NSGetExecutablePath(path, &n) != 0) return 1;
  char script[4200]; snprintf(script, sizeof(script), "%s/../Resources/launch.sh", dirname(path));
  char *args[4] = { "/bin/zsh", script, argc > 1 ? argv[1] : NULL, NULL };
  pid_t pid; if (posix_spawn(&pid, "/bin/zsh", NULL, NULL, args, environ) != 0) return 1;
  int st = 0; waitpid(pid, &st, 0);
  return WIFEXITED(st) ? WEXITSTATUS(st) : 1;
}
