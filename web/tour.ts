import { driver, type DriveStep } from 'driver.js';

/** One stop for each part of the screen, in the order a first-time visitor needs them. */
const STEPS: DriveStep[] = [
  {
    element: '.mode',
    popover: {
      title: 'Where the answers come from',
      description: 'In replay mode, the AI answers are real ones that were recorded earlier. You get the same result every time.',
      side: 'bottom',
    },
  },
  {
    element: '.taskbar',
    popover: {
      title: 'Start a task',
      description: 'Press Start task now. Ana, a made-up teacher, asks for a quiz, and the agents do the rest in about 8 seconds.',
      side: 'bottom',
    },
  },
  {
    element: '.counters',
    popover: {
      title: 'See who gets the work',
      description: 'Each agent hires the next one, and the highest score wins. "Why" shows the reason. Press a name to see its owner and every change to its score.',
      side: 'bottom',
    },
  },
  {
    element: '.activity',
    popover: {
      title: 'Check every message',
      description: 'Agents can only act by sending a signed message. The network accepts or refuses each one, and says why.',
      side: 'left',
    },
  },
  {
    element: '.attacks',
    popover: {
      title: 'Attack the network',
      description: 'Steal a name, fake the reviews or hand in invented work. You see what was tried, and every score before and after.',
      side: 'top',
    },
  },
  {
    element: '.stop-controls',
    popover: {
      title: 'Stop the agents',
      description: 'Stop all agents works even in the middle of a task: the network refuses their work. Reset demo brings back the starting state.',
      side: 'bottom',
      align: 'end',
    },
  },
];

/** Starts only when someone asks for it. At the end, the keyboard focus goes to "Show me around". */
export function startTour(): void {
  driver({
    steps: STEPS,
    showProgress: true,
    progressText: '{{current}} of {{total}}',
    nextBtnText: 'Next',
    prevBtnText: 'Back',
    doneBtnText: 'Finish',
    closeBtnLabel: 'Close the tour',
    animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    overlayColor: '#1c2e8c',
    overlayOpacity: 0.5,
    stagePadding: 4,
    stageRadius: 14,
    onDestroyed: () => document.getElementById('show-me-around')?.focus(),
  }).drive();
}
