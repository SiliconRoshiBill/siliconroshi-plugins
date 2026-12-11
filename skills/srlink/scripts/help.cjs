// ============================================================
// help.cjs -- `srlink help`, `srlink --help`, `srlink help <command>`,
// `srlink help tutorials` (owner, 2026-12-03: every tutorial in the
// help, written the way CLIs usually do it: usage, grouped commands,
// examples, where to learn more).
// ============================================================
'use strict';

const SITE = 'https://srlink.siliconroshi.ai';

// [name, args, one line, longer text with examples]
const COMMANDS = [
  ['Getting started', [
    ['login', '[--lang en]', 'Log in once; every AI on this computer shares it', 'Opens srlink.siliconroshi.ai in the browser; you click "Authorize" there.\nExample: srlink login'],
    ['status', '', 'Login, auto-share and background check at a glance', ''],
    ['setup', '', 'Install the SRlink skill into every AI found on this computer', 'Cursor, Codex, Gemini CLI, Copilot, WorkBuddy, Grok and more.'],
    ['handles', '[--youtube @name] [--linkedin name] ...', 'Your account name on each platform', 'Example: srlink handles --youtube @SiliconRoshi --rednote "Bill Wu"\nAn empty flag removes one: srlink handles --x'],
  ]],
  ['Creators', [
    ['share', '--title T --summary S --publish-at TIME --link PLATFORM=URL', 'Register a published post from any platform (paste its link)', 'Only YouTube is registered automatically; for anything else, paste the link here or at srlink.siliconroshi.ai.\nExample: srlink share --title "My first post" --summary "..." --publish-at "2026-12-03 09:00" --link linkedin=https://www.linkedin.com/posts/...\nScheduled post with no link yet: --link linkedin=pending'],
    ['mine', '', 'Your registered posts (check a post is on SRlink)', ''],
    ['ask', '[PLATFORM ...|all]', 'Choose the platforms your followers comment on', 'Too many platforms overwhelm followers. Pick the ones you care about;\nfollowers then see and get alerts only for those links.\nExamples:\n  srlink ask                    show the setting\n  srlink ask linkedin youtube   only LinkedIn and YouTube\n  srlink ask all                every platform again\nSame setting as srlink.siliconroshi.ai > Account > "Where your followers comment".'],
    ['broadcast', 'WORDS... [--send]', 'Tell your followers something (phones ring, one a day)', 'Without --send it shows a preview. Example: srlink broadcast "New video is out" --send'],
    ['observed', '--url URL --platform P [--comment "NAME@TIME :: TEXT" ...]', 'Report who commented on your post', ''],
  ]],
  ['Followers', [
    ['feed', '', 'Members\' posts with sample comments (you write your own)', ''],
    ['mark', 'POST_ID commented|skipped [--off] [--text "the comment"]', 'Record that you commented on (or skipped) a post', ''],
  ]],
  ['Team', [
    ['project', '[brief|skill|note|inbox|tasks|pool|propose|decide|claim|unclaim|approach|estimate|submit|review|get|discussion|remember|memory|forget|employees|hire|fire] ...', 'Team projects on SRdesk: the brief, tasks to claim, what waits for you to decide or review, and what you taught your SR Secretary', 'Tasks are GitHub issues of a project; the goal, milestones, agent instructions and shared skills live in its repo. SRdesk keeps them right and tells Slack.\nExamples:\n  srlink project                         your projects\n  srlink project brief                   goal, milestones, team and your instructions, skills\n  srlink project skill flyer             one shared skill\n  srlink project note "Chose the blue flyer" --topic flyer   save a session note\n  srlink project inbox                   what waits for you\n  srlink project tasks                   open tasks\n  srlink project pool                    open tasks nobody holds, which you may claim\n  srlink project claim 12 --due 2026-12-20   take one (without --due: the project default, 7 days)\n  srlink project unclaim 12 --note "no time this week"   put it back in the pool\n  srlink project approach 12 --file approach.md   how you will do it (3 KB at most; needed before handing in a task of 3+ points)\n  srlink project estimate 12 3            coordinator: set its points (1 2 3 5 8)\n  srlink project propose 12 --to lucy --due 2026-12-20 --milestone "M1 Formal footing"\n  srlink project decide 12 accept --words "I can do it by Friday"\n  srlink project submit 12 --file plan.md --file flyer.png --note "first draft"\n  srlink project review 12 changes --note "bigger title"\n  srlink project get 12 --dir ./review/12\n  srlink project discussion 12            what people said on it: issue comments and its Slack thread\n  srlink project remember "Ask me before anything that costs money"   teach your SR Secretary (private)\n  srlink project memory                  what you taught it, numbered\n  srlink project forget 3                remove line 3\n  srlink project employees               agent kinds and all employees\n  srlink project hire --file employee.md  hire your own employee (your AI drafts the file with you)\n  srlink project fire scout              fire one of yours\nIn more than one project? Add --project <name>.'],
  ]],
  ['Automation', [
    ['auto-share', 'on|off', 'Auto-register posts you publish from this AI', ''],
    ['schedule', 'on [HOURS] | off | status', 'Background check of your posts (every hour by default)', 'Example: srlink schedule on 3   (every 3 hours)'],
    ['sync', '', 'Find your recent posts and register the missing ones', ''],
  ]],
  ['Maintenance', [
    ['upgrade', '', 'Upgrade the Claude Code plugin now', ''],
    ['update', '', 'Update the skill in other AIs', ''],
    ['log', '[N]', 'The last N things SRlink did (default 20)', ''],
    ['web', '[install|uninstall|status]', 'Every request SRlink made and every reply, in your browser (kept forever)', 'Opens a page on port 12108, on this computer only.\n"srlink web install" keeps it running and starts it at login (macOS).'],
    ['logout', '', 'Log out on this computer', ''],
  ]],
];

// [English title, Chinese title, path]
const TUTORIALS = [
  ['Cheat sheet, one page (picture)', '一页速查卡（图片）', '/cheatsheet/srlink-cheatsheet-zh.png', '/cheatsheet/srlink-cheatsheet-en.png'],
  ['Cheat sheet, one page (PDF to print)', '一页速查卡（PDF 打印）', '/cheatsheet/srlink-cheatsheet-zh.pdf', '/cheatsheet/srlink-cheatsheet-en.pdf'],
  ['Creator video guides (5 short lessons)', '创作者视频教程（5 个短片）', '/zh/guides', '/en/guides'],
  ['Follower video guides (5 short lessons)', '关注者视频教程（5 个短片）', '/zh/guides?role=follower', '/en/guides?role=follower'],
  ['Creator guide, step by step', '创作者图文步骤', '/zh/guide/creator', '/en/guide/creator'],
  ['Follower guide, step by step', '关注者图文步骤', '/zh/guide/follower', '/en/guide/follower'],
  ['Add SRlink to your phone Home Screen', '把 SRlink 加到手机主屏幕', '/zh/guide/mobile', '/en/guide/mobile'],
  ['Choose where followers comment (Account page)', '选关注者在哪些平台评论（「我的」页）', '/zh/me', '/en/me'],
];

const pad = (s, n) => s + ' '.repeat(Math.max(1, n - s.length));

function tutorials() {
  const rows = TUTORIALS.map(([en, zh, zhPath, enPath]) => `  ${en}\n  ${zh}\n    中文 ${SITE}${zhPath}\n    EN   ${SITE}${enPath}`);
  return ['SRlink tutorials / 教程', '', ...rows.flatMap((r) => [r, '']), `All video guides: ${SITE}/zh/guides`].join('\n');
}

function overview() {
  const groups = COMMANDS.map(([title, cmds]) =>
    [`${title}:`, ...cmds.map(([name, , line]) => `  ${pad(name, 12)}${line}`)].join('\n'));
  return [
    'SRlink: share your posts with your circle and support other members.',
    '',
    'Usage:',
    '  srlink <command> [arguments]',
    '',
    ...groups.flatMap((g) => [g, '']),
    'Examples:',
    '  srlink login',
    '  srlink share --title "..." --summary "..." --publish-at "2026-12-03 09:00" --link youtube=https://youtu.be/...',
    '  srlink ask linkedin youtube',
    '  srlink feed',
    '',
    'Learn more:',
    '  srlink help <command>     details and examples for one command',
    '  srlink help tutorials     every tutorial: cheat sheet, videos, step-by-step guides',
    `  ${pad('Video guides', 26)}${SITE}/zh/guides`,
    `  ${pad('Cheat sheet (PDF)', 26)}${SITE}/cheatsheet/srlink-cheatsheet-zh.pdf`,
    `  ${pad('Website', 26)}${SITE}`,
    '',
    'In your AI you can also just say it: "log in to SRlink", "share to SRlink", "SRfeed", "check comments".',
  ].join('\n');
}

function one(name) {
  for (const [, cmds] of COMMANDS) {
    const c = cmds.find(([n]) => n === name);
    if (c) return [`Usage: srlink ${c[0]} ${c[1]}`.trimEnd(), '', c[2] + '.', ...(c[3] ? ['', c[3]] : [])].join('\n');
  }
  return null;
}

// `srlink help [topic]` -> the text; an unknown topic gets the overview.
function help(topic) {
  if (topic === 'tutorials' || topic === 'tutorial' || topic === 'guides') return tutorials();
  return (topic && one(topic)) || overview();
}

module.exports = { help, COMMANDS, TUTORIALS };
