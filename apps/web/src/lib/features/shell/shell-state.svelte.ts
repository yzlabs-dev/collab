/**
 * Tracks whether the signed-in app shell is mounted. The root layout uses it
 * to show the offline bar only on screens without the shell's top bar (login,
 * error pages); the shell renders its own bar under the top bar.
 */
class ShellState {
  mounted = $state(false);
}

export const shellState = new ShellState();
