// The words of answering from the page, in English and Russian. Kept apart from the board's other
// words so the whole of what the owner is told about sending an answer can be read in one place.
import { runsInWindow } from './labels'

const en = {
  whySetting: 'Answers from the board are switched off in the plugin settings. Answer in Orca.',
  whyReadOnly: 'This page is read-only. With answers enabled, open a new plugin tab or run the floating window command in Orca.',
  whyDemo: 'Demo: nothing is sent.',
  whyUnsupported: 'This page cannot send answers. Answer in Orca.',
  onUntil: 'Answers are on until {t}',
  on: 'Answers are on',
  block: 'Block answers',
  blockHint: 'Block answers in every active tab and window. The plugin setting stays on.',
  blocked: 'Answers are blocked. Open a new plugin tab or run the floating window command in Orca.',
  ownWords: 'Answer in my own words',
  backToChoices: 'Back to the choices',
  textLabel: 'Your answer in your own words',
  textHint: 'Enter makes a new line. Outer spaces are trimmed. Press Send answer to send.',
  count: '{n} of {max}',
  to: 'To: {bot} · #{n} {title}',
  yours: 'Your answer:',
  sendsTo:
    'It goes to {bot} as a message about this task (this is not Orca’s own answer button). Sending does not change the task status. You cannot undo it.',
  send: 'Send answer',
  sending: 'Sending…',
  reset: 'Reset',
  sent: 'Sent at {t}. Waiting for {bot} to take the answer. The task stays in “Needs you” until the bot moves it.',
  answered: 'The question from {bot} was answered at {t}. Check the task in Orca.',
  pending: 'An answer to this question is awaiting confirmation. Check the task in Orca.',
  refusedHere: 'Your answer was not sent.',
  quiet: 'The question from {bot} is still listed after 5 minutes. Check the task in Orca.',
  unknown:
    'Not confirmed. The answer may or may not have reached the bot. Look at the task in Orca before answering again.',
  check: 'Check delivery',
  openInOrca: 'Open in Orca',
  notSent: 'Not sent. Orca did not take the message, so nothing reached the bot.',
  tryAgain: 'Try again',
  noWorkspace: 'Open a workspace in Orca first: the plugin needs one to send from. Nothing was sent.',
  notWaiting: 'The task no longer waits for you. Nothing was sent.',
  changed: 'The bot changed its question. Review the new question.',
  rate: 'Too many answers in a row. Try again in {n} s.',
  busy: 'Your answer was not sent. Another answer for this task is in progress.',
  duplicate: 'An answer for this question was sent or is awaiting confirmation. Nothing more was sent.',
  off: 'Answers from the board are switched off. Nothing was sent.',
  textOff: 'Answering in your own words is switched off in the plugin settings. Nothing was sent.',
  bad: 'Check the answer. Use 1–2000 characters, up to 40 lines and no control characters.',
  offline: 'No connection. Your choice is kept; sending waits until the page is back.',
  demo: 'Demo: nothing is sent.',
  star: 'recommended',
  pickMany: 'any of these',
  pickOne: 'one of these',
}
export type AnswerWords = typeof en
const ru: AnswerWords = {
  whySetting: 'Ответы с доски выключены в настройках плагина. Ответьте в Orca.',
  whyReadOnly: 'Здесь доступно только чтение. Если ответы включены, откройте новую вкладку плагина или запустите окно командой из Orca.',
  whyDemo: 'Демо: ничего не отправляется.',
  whyUnsupported: 'С этой страницы нельзя отправить ответ. Ответьте в Orca.',
  onUntil: 'Ответы включены до {t}',
  on: 'Ответы включены',
  block: 'Заблокировать',
  blockHint: 'Заблокировать ответы во всех открытых вкладках и окнах. Настройка плагина останется включённой.',
  blocked: 'Ответы заблокированы. Откройте новую вкладку плагина или запустите окно командой из Orca.',
  ownWords: 'Ответить своими словами',
  backToChoices: 'Вернуться к вариантам',
  textLabel: 'Ваш ответ своими словами',
  textHint: 'Enter переносит строку. Пробелы по краям удаляются. Для отправки нажмите «Отправить ответ».',
  count: '{n} из {max}',
  to: 'Кому: {bot} · #{n} {title}',
  yours: 'Ваш ответ:',
  sendsTo:
    'Уйдёт боту {bot} сообщением к этой задаче (это не кнопка ответа самой Orca). Статус задачи не изменится от отправки. Отменить отправку нельзя.',
  send: 'Отправить ответ',
  sending: 'Отправляем…',
  reset: 'Сбросить',
  sent: 'Отправлено в {t}. Ждём, когда {bot} возьмёт ответ. Задача останется в «Ждёт вас», пока бот её не переведёт.',
  answered: 'На вопрос от {bot} уже ответили в {t}. Проверьте задачу в Orca.',
  pending: 'Ответ на этот вопрос ждёт подтверждения. Проверьте задачу в Orca.',
  refusedHere: 'Ваш ответ не отправлен.',
  quiet: 'Вопрос от {bot} всё ещё в списке спустя 5 минут. Проверьте задачу в Orca.',
  unknown:
    'Не подтверждено. Ответ мог дойти, а мог и нет. Посмотрите задачу в Orca, прежде чем отвечать снова.',
  check: 'Проверить доставку',
  openInOrca: 'Открыть в Orca',
  notSent: 'Не отправлено. Orca не приняла сообщение, до бота ничего не дошло.',
  tryAgain: 'Повторить',
  noWorkspace: 'Сначала откройте в Orca любое рабочее пространство: плагину нужно откуда отправлять. Ничего не отправлено.',
  notWaiting: 'Задача больше не ждёт вас. Ничего не отправлено.',
  changed: 'Бот изменил вопрос. Проверьте новый вопрос.',
  rate: 'Слишком много ответов подряд. Повторите через {n} с.',
  busy: 'Ваш ответ не отправлен. Другой ответ по этой задаче уже отправляется.',
  duplicate: 'Ответ на этот вопрос отправлен или ждёт подтверждения. Больше ничего не отправлено.',
  off: 'Ответы с доски выключены. Ничего не отправлено.',
  textOff: 'Ответ своими словами выключен в настройках плагина. Ничего не отправлено.',
  bad: 'Проверьте ответ. Введите от 1 до 2000 символов, до 40 строк, без управляющих символов.',
  offline: 'Нет связи. Ваш выбор сохранён; отправка ждёт, пока страница вернётся.',
  demo: 'Демо: ничего не отправляется.',
  star: 'рекомендуется',
  pickMany: 'любые из вариантов',
  pickOne: 'один из вариантов',
}
export function answerWords(locale: string | undefined): AnswerWords {
  const russian = locale?.toLowerCase().startsWith('ru')
  const words = russian ? ru : en
  if (!runsInWindow()) return words
  const hint = russian
    ? 'Здесь доступно только чтение. Если ответы включены, снова запустите команду «Open Kanban for Bot in the floating window» в Orca.'
    : 'This window is read-only. With answers enabled, run “Open Kanban for Bot in the floating window” in Orca again.'
  return { ...words, whyReadOnly: hint, blocked: hint }
}
