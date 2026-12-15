// server/src/learning/exercise-bank.ts
/**
 * Hand-written "word usage" practice for the Exercises page: the small words and fixed phrases that grammar lessons
 * and word lists don't cover. Five kinds, A1 to C1, about five of each kind per level.
 *
 * Choice items keep the right answer FIRST (the page shuffles). Every gap is written "___". Options were chosen so
 * only one is right in the sentence as written (no "both are fine in British English" traps).
 */

import type { GrammarLevel } from '../grammar/grammar.content';

export const USAGE_CATEGORIES = ['prepositions', 'collocations', 'phrasal-verbs', 'word-forms', 'spot-the-mistake'] as const;
export type UsageCategory = (typeof USAGE_CATEGORIES)[number];

export const USAGE_TITLES: Record<UsageCategory, string> = {
  prepositions: 'Prepositions',
  collocations: 'Collocations',
  'phrasal-verbs': 'Phrasal verbs',
  'word-forms': 'Word forms',
  'spot-the-mistake': 'Spot the mistake',
};

export type UsageItem =
  /** Pick the word that fills the gap; options[0] is right */
  | { id: string; level: GrammarLevel; category: UsageCategory; kind: 'choose'; prompt: string; options: string[]; explanation: string }
  /** Type the right form of the word in brackets */
  | { id: string; level: GrammarLevel; category: UsageCategory; kind: 'form'; prompt: string; answers: string[]; explanation: string }
  /** Tap the one wrong word; `wrong` is its position among the space-separated words, `fix` replaces it */
  | { id: string; level: GrammarLevel; category: UsageCategory; kind: 'spot'; sentence: string; wrong: number; fix: string; explanation: string };

const choose = (id: string, level: GrammarLevel, category: UsageCategory, prompt: string, options: [string, string, string, string], explanation: string): UsageItem => ({
  id,
  level,
  category,
  kind: 'choose',
  prompt,
  options,
  explanation,
});
const form = (id: string, level: GrammarLevel, prompt: string, answers: string[], explanation: string): UsageItem => ({
  id,
  level,
  category: 'word-forms',
  kind: 'form',
  prompt,
  answers,
  explanation,
});
const spot = (id: string, level: GrammarLevel, sentence: string, wrong: number, fix: string, explanation: string): UsageItem => ({
  id,
  level,
  category: 'spot-the-mistake',
  kind: 'spot',
  sentence,
  wrong,
  fix,
  explanation,
});

const P = 'prepositions' as const;
const C = 'collocations' as const;
const V = 'phrasal-verbs' as const;

export const USAGE: UsageItem[] = [
  // ---------------------------------------------------------------- prepositions
  choose('p-a1-1', 'A1', P, 'I was born ___ 2010.', ['in', 'on', 'at', 'to'], 'Use "in" with years, months and seasons.'),
  choose('p-a1-2', 'A1', P, 'The meeting is ___ Monday.', ['on', 'in', 'at', 'by'], 'Use "on" with days and dates.'),
  choose('p-a1-3', 'A1', P, "She gets up ___ seven o'clock.", ['at', 'in', 'on', 'by'], 'Use "at" with clock times.'),
  choose('p-a1-4', 'A1', P, 'The keys are ___ the table.', ['on', 'at', 'of', 'to'], 'Use "on" for something resting on a surface.'),
  choose('p-a1-5', 'A1', P, 'We live ___ Dhaka.', ['in', 'at', 'on', 'to'], 'Use "in" with cities and countries.'),
  choose('p-a2-1', 'A2', P, "I'm interested ___ music.", ['in', 'on', 'at', 'about'], 'We say "interested in" something.'),
  choose('p-a2-2', 'A2', P, 'She is good ___ maths.', ['at', 'in', 'on', 'for'], 'We are "good at" a skill or subject.'),
  choose('p-a2-3', 'A2', P, 'We arrived ___ the airport late.', ['at', 'to', 'on', 'into'], 'Use "arrive at" a building or place, "arrive in" a city or country. Never "arrive to".'),
  choose('p-a2-4', 'A2', P, "He's afraid ___ dogs.", ['of', 'from', 'at', 'with'], 'We are "afraid of" something.'),
  choose('p-a2-5', 'A2', P, "I'll see you ___ the morning.", ['in', 'on', 'at', 'by'], 'Use "in the morning / afternoon / evening", but "at night".'),
  choose('p-b1-1', 'B1', P, 'It depends ___ the weather.', ['on', 'of', 'from', 'at'], 'We say "depend on".'),
  choose('p-b1-2', 'B1', P, 'She apologised ___ being late.', ['for', 'about', 'of', 'on'], 'You "apologise for" something you did.'),
  choose('p-b1-3', 'B1', P, "I'm not used ___ getting up early.", ['to', 'with', 'for', 'at'], '"Be used to" + -ing means "be familiar with".'),
  choose('p-b1-4', 'B1', P, 'He insisted ___ paying for dinner.', ['on', 'in', 'at', 'for'], 'We say "insist on" + -ing.'),
  choose('p-b1-5', 'B1', P, 'They congratulated her ___ the new job.', ['on', 'for', 'about', 'with'], 'We "congratulate someone on" something.'),
  choose('p-b2-1', 'B2', P, 'There has been a sharp rise ___ prices.', ['in', 'on', 'at', 'to'], 'A rise, fall or increase "in" something; "of" gives the amount ("a rise of 5%").'),
  choose('p-b2-2', 'B2', P, 'She takes pride ___ her work.', ['in', 'on', 'of', 'at'], 'We "take pride in" something (but we are "proud of" it).'),
  choose('p-b2-3', 'B2', P, 'He was accused ___ stealing the money.', ['of', 'for', 'with', 'about'], 'Someone is "accused of" doing something.'),
  choose('p-b2-4', 'B2', P, 'We succeeded ___ finishing on time.', ['in', 'at', 'on', 'to'], 'We "succeed in" + -ing.'),
  choose('p-b2-5', 'B2', P, "I'm not aware ___ any problems.", ['of', 'about', 'with', 'on'], 'We are "aware of" something.'),
  choose('p-c1-1', 'C1', P, 'Her success is attributable ___ hard work.', ['to', 'for', 'on', 'with'], '"Attributable to" means "caused by".'),
  choose('p-c1-2', 'C1', P, 'The plan is contingent ___ funding.', ['on', 'to', 'with', 'of'], '"Contingent on" means "depending on".'),
  choose('p-c1-3', 'C1', P, 'The new rules are consistent ___ the law.', ['with', 'to', 'of', 'on'], 'Something is "consistent with" something else.'),
  choose('p-c1-4', 'C1', P, 'She has a real aptitude ___ languages.', ['for', 'in', 'of', 'at'], 'We have "an aptitude for" something.'),
  choose('p-c1-5', 'C1', P, 'They were deprived ___ sleep.', ['of', 'from', 'at', 'by'], 'People are "deprived of" something they need.'),

  // ---------------------------------------------------------------- collocations
  choose('c-a1-1', 'A1', C, 'Please ___ your homework.', ['do', 'make', 'take', 'have'], 'We "do" homework, housework and exercises.'),
  choose('c-a1-2', 'A1', C, 'Can I ___ a question?', ['ask', 'say', 'tell', 'speak'], 'We "ask" a question.'),
  choose('c-a1-3', 'A1', C, "Let's ___ a photo.", ['take', 'make', 'do', 'get'], 'In English we "take" a photo.'),
  choose('c-a1-4', 'A1', C, "Don't ___ a noise, the baby is asleep.", ['make', 'do', 'take', 'say'], 'We "make" a noise.'),
  choose('c-a1-5', 'A1', C, '___ me the truth.', ['Tell', 'Say', 'Speak', 'Talk'], 'We "tell" the truth, a lie or a story.'),
  choose('c-a2-1', 'A2', C, 'Could you ___ me a favour?', ['do', 'make', 'give', 'take'], 'We "do someone a favour".'),
  choose('c-a2-2', 'A2', C, "It's raining ___.", ['heavily', 'strongly', 'hardly', 'highly'], 'Rain is "heavy", so it rains "heavily". "Hardly" means "almost not".'),
  choose('c-a2-3', 'A2', C, 'She ___ a mistake in the test.', ['made', 'did', 'took', 'had'], 'We "make" a mistake.'),
  choose('c-a2-4', 'A2', C, 'I ___ my best.', ['did', 'made', 'took', 'had'], 'We "do our best".'),
  choose('c-a2-5', 'A2', C, 'We ___ a great time at the party.', ['had', 'made', 'did', 'took'], 'We "have a good time".'),
  choose('c-b1-1', 'B1', C, 'The company ___ a profit last year.', ['made', 'did', 'took', 'won'], 'A business "makes" a profit or a loss.'),
  choose('c-b1-2', 'B1', C, 'Please ___ attention to the instructions.', ['pay', 'put', 'take', 'make'], 'We "pay attention to" something.'),
  choose('c-b1-3', 'B1', C, 'He ___ a promise to call every day.', ['made', 'did', 'said', 'told'], 'We "make" (and keep, or break) a promise.'),
  choose('c-b1-4', 'B1', C, 'There was ___ traffic on the way home.', ['heavy', 'strong', 'big', 'hard'], 'Busy roads have "heavy" traffic.'),
  choose('c-b1-5', 'B1', C, 'I ___ the point of your story.', ['see', 'look', 'watch', 'view'], 'We "see the point" when we understand it.'),
  choose('c-b2-1', 'B2', C, 'The new law will ___ effect next month.', ['take', 'make', 'have', 'do'], 'A law "takes effect" when it starts to apply.'),
  choose('c-b2-2', 'B2', C, 'She ___ an important role in the project.', ['played', 'made', 'did', 'took'], 'Someone "plays a role" in something.'),
  choose('c-b2-3', 'B2', C, 'They ___ a compromise after hours of talks.', ['reached', 'did', 'arrived', 'got'], 'We "reach" a compromise, an agreement or a decision.'),
  choose('c-b2-4', 'B2', C, 'He has a ___ knowledge of history.', ['deep', 'high', 'tall', 'heavy'], 'Knowledge is "deep" (or "thorough"), not high.'),
  choose('c-b2-5', 'B2', C, 'Smoking is ___ prohibited in the building.', ['strictly', 'highly', 'deeply', 'heavily'], 'Rules are "strictly" forbidden or prohibited.'),
  choose('c-c1-1', 'C1', C, 'The report ___ serious concerns about safety.', ['raised', 'rose', 'lifted', 'grew'], 'We "raise" concerns, questions or doubts. "Rose" has no object.'),
  choose('c-c1-2', 'C1', C, 'She is a ___ supporter of the plan.', ['staunch', 'heavy', 'thick', 'hard'], 'A loyal, firm supporter is "staunch".'),
  choose('c-c1-3', 'C1', C, 'The results ___ little doubt that it works.', ['leave', 'let', 'make', 'give'], 'Evidence "leaves little doubt" about something.'),
  choose('c-c1-4', 'C1', C, 'We must ___ a balance between cost and quality.', ['strike', 'hit', 'beat', 'knock'], 'We "strike a balance" between two things.'),
  choose('c-c1-5', 'C1', C, 'The film ___ a chord with young viewers.', ['struck', 'hit', 'rang', 'played'], 'Something that feels familiar or moving "strikes a chord".'),

  // ---------------------------------------------------------------- phrasal verbs
  choose('v-a1-1', 'A1', V, 'Please ___ down. The doctor will see you soon.', ['sit', 'stand', 'get', 'put'], '"Sit down" means take a seat.'),
  choose('v-a1-2', 'A1', V, 'I ___ up at seven every day.', ['wake', 'look', 'put', 'turn'], '"Wake up" means stop sleeping.'),
  choose('v-a1-3', 'A1', V, "___ on your coat, it's cold.", ['Put', 'Take', 'Get', 'Turn'], '"Put on" clothes means start wearing them; "take off" means remove them.'),
  choose('v-a1-4', 'A1', V, 'Can you ___ off the TV?', ['turn', 'take', 'put', 'get'], '"Turn off" a machine or light stops it.'),
  choose('v-a1-5', 'A1', V, "I'm ___ for my keys.", ['looking', 'seeing', 'watching', 'finding'], '"Look for" means try to find.'),
  choose('v-a2-1', 'A2', V, 'She ___ after her little brother.', ['looks', 'takes', 'gets', 'puts'], '"Look after" means take care of.'),
  choose('v-a2-2', 'A2', V, 'Please fill ___ this form.', ['in', 'up', 'on', 'at'], 'You "fill in" (or "fill out") a form.'),
  choose('v-a2-3', 'A2', V, 'The plane ___ off at ten.', ['took', 'got', 'went', 'put'], 'A plane "takes off" when it leaves the ground.'),
  choose('v-a2-4', 'A2', V, 'I ran ___ of milk.', ['out', 'off', 'away', 'up'], '"Run out of" means have none left.'),
  choose('v-a2-5', 'A2', V, 'Can you ___ me up at the station?', ['pick', 'take', 'get', 'bring'], '"Pick someone up" means collect them in a car.'),
  choose('v-b1-1', 'B1', V, "I'll ___ into the problem tomorrow.", ['look', 'see', 'get', 'put'], '"Look into" means investigate.'),
  choose('v-b1-2', 'B1', V, 'They ___ off the meeting until Friday.', ['put', 'took', 'called', 'set'], '"Put off" means postpone. "Call off" would cancel it completely.'),
  choose('v-b1-3', 'B1', V, 'She ___ up smoking last year.', ['gave', 'took', 'put', 'made'], '"Give up" a habit means stop doing it.'),
  choose('v-b1-4', 'B1', V, "I can't ___ up with this noise any more.", ['put', 'get', 'keep', 'make'], '"Put up with" means accept something unpleasant.'),
  choose('v-b1-5', 'B1', V, 'We need to ___ out how this works.', ['figure', 'look', 'take', 'give'], '"Figure out" means understand after thinking.'),
  choose('v-b2-1', 'B2', V, 'The fire alarm ___ off in the middle of the night.', ['went', 'got', 'took', 'set'], 'An alarm "goes off" when it starts ringing.'),
  choose('v-b2-2', 'B2', V, 'He ___ up a new business last year.', ['set', 'put', 'took', 'made'], '"Set up" a business means start it.'),
  choose('v-b2-3', 'B2', V, 'The storm meant the match was ___ off, and it was never played.', ['called', 'put', 'taken', 'set'], '"Call off" means cancel. "Put off" would mean it was played later.'),
  choose('v-b2-4', 'B2', V, 'Prices have ___ up again.', ['gone', 'come', 'put', 'taken'], 'Prices "go up" (rise) and "come down" (fall).'),
  choose('v-b2-5', 'B2', V, 'I ___ across an old photo while cleaning.', ['came', 'went', 'got', 'took'], '"Come across" means find by chance.'),
  choose('v-c1-1', 'C1', V, "The evidence doesn't ___ up to close examination.", ['stand', 'keep', 'put', 'make'], '"Stand up to" scrutiny means stay convincing when checked.'),
  choose('v-c1-2', 'C1', V, 'The new policy was ___ out across the country.', ['rolled', 'turned', 'put', 'spread'], '"Roll out" means introduce step by step to many places.'),
  choose('v-c1-3', 'C1', V, 'She ___ down the job offer.', ['turned', 'put', 'let', 'took'], '"Turn down" an offer means refuse it.'),
  choose('v-c1-4', 'C1', V, 'The talks ___ down after the two sides failed to agree.', ['broke', 'fell', 'went', 'came'], 'Talks "break down" when they fail.'),
  choose('v-c1-5', 'C1', V, "We'll have to ___ for the lost time by working late.", ['make up', 'put up', 'take up', 'set up'], '"Make up for" means do something to cover a loss.'),

  // ---------------------------------------------------------------- word forms
  form('f-a1-1', 'A1', 'She is a good ___. (sing)', ['singer'], 'A person who sings is a "singer".'),
  form('f-a1-2', 'A1', 'He drives very ___. (slow)', ['slowly'], 'Adverbs describe how we do something: slow → slowly.'),
  form('f-a1-3', 'A1', 'It was a ___ day. (sun)', ['sunny'], 'sun → sunny (double the n, add -y).'),
  form('f-a1-4', 'A1', 'My brother is ___ than me. (tall)', ['taller'], 'Short adjectives add -er to compare.'),
  form('f-a1-5', 'A1', 'The ___ of the film was great. (end)', ['ending'], 'The way something ends is its "ending".'),
  form('f-a2-1', 'A2', 'She speaks English ___. (fluent)', ['fluently'], 'fluent → fluently: an adverb for how she speaks.'),
  form('f-a2-2', 'A2', 'Thank you for the ___. (invite)', ['invitation'], 'The noun of "invite" is "invitation".'),
  form('f-a2-3', 'A2', 'It was a very ___ film. (bore)', ['boring'], '-ing describes the thing (boring film); -ed describes the feeling (bored people).'),
  form('f-a2-4', 'A2', 'I felt very ___ after my holiday. (relax)', ['relaxed'], '-ed describes how a person feels.'),
  form('f-a2-5', 'A2', 'He is the ___ person in our class. (funny)', ['funniest'], 'funny → funniest: y becomes i, add -est.'),
  form('f-b1-1', 'B1', 'Her ___ surprised everyone. (decide)', ['decision'], 'The noun of "decide" is "decision".'),
  form('f-b1-2', 'B1', "It's ___ to go out in this storm. (danger)", ['dangerous'], 'danger → dangerous (adjective).'),
  form('f-b1-3', 'B1', 'The test was ___ easy. (surprise)', ['surprisingly'], 'An adverb before an adjective: surprisingly easy.'),
  form('f-b1-4', 'B1', 'We need more ___ about the trip. (inform)', ['information'], '"Information" is the noun, and it has no plural.'),
  form('f-b1-5', 'B1', 'He was ___ with the result. (satisfy)', ['satisfied'], 'People feel "satisfied"; results are "satisfying".'),
  form('f-b2-1', 'B2', 'The ___ of the bridge took two years. (construct)', ['construction'], 'construct → construction (noun).'),
  form('f-b2-2', 'B2', "It's ___ to drive without a licence. (legal)", ['illegal'], 'legal → illegal: il- before l makes the opposite.'),
  form('f-b2-3', 'B2', 'Her ___ to help others is amazing. (willing)', ['willingness'], 'willing → willingness: -ness makes a noun.'),
  form('f-b2-4', 'B2', 'The instructions were ___ and hard to follow. (clear)', ['unclear'], 'clear → unclear: un- makes the opposite.'),
  form('f-b2-5', 'B2', 'There is no ___ between the two cases. (compare)', ['comparison'], 'compare → comparison (noun).'),
  form('f-c1-1', 'C1', 'Sadly, the rescue attempt was ___. (success)', ['unsuccessful'], 'success → successful → unsuccessful (it failed).'),
  form('f-c1-2', 'C1', 'The committee reached its decision ___. (unanimous)', ['unanimously'], 'unanimous → unanimously: everyone agreed.'),
  form('f-c1-3', 'C1', 'There is a ___ of skilled workers. (short)', ['shortage'], 'short → shortage: not enough of something.'),
  form('f-c1-4', 'C1', 'The noise from the street was ___. (bear)', ['unbearable'], 'bear (put up with) → bearable → unbearable.'),
  form('f-c1-5', 'C1', 'The two reports are ___ different. (fundamental)', ['fundamentally'], 'An adverb before an adjective: fundamentally different.'),

  // ---------------------------------------------------------------- spot the mistake
  spot('s-a1-1', 'A1', 'She go to school every day.', 1, 'goes', 'With he, she and it, the present simple adds -s: she goes.'),
  spot('s-a1-2', 'A1', 'I have two brother at home.', 3, 'brothers', 'After two, three... the noun is plural: two brothers.'),
  spot('s-a1-3', 'A1', 'They is my friends.', 1, 'are', 'Use "are" with they.'),
  spot('s-a1-4', 'A1', "He don't like coffee.", 1, "doesn't", 'With he, she and it, the negative is "doesn\'t".'),
  spot('s-a1-5', 'A1', 'There is many people here.', 1, 'are', 'With a plural (many people) use "there are".'),
  spot('s-a2-1', 'A2', 'I goed to the park yesterday.', 1, 'went', '"Go" is irregular: the past is "went".'),
  spot('s-a2-2', 'A2', 'Did you saw the film?', 2, 'see', 'After "did", use the base form: did you see.'),
  spot('s-a2-3', 'A2', 'We was at home last night.', 1, 'were', 'Use "were" with we, you and they.'),
  spot('s-a2-4', 'A2', 'I have been here since two hours.', 4, 'for', 'Use "for" with a length of time, "since" with a starting point.'),
  spot('s-a2-5', 'A2', 'My father works in a hospital and he enjoy it.', 8, 'enjoys', 'He enjoys: -s with he, she and it.'),
  spot('s-b1-1', 'B1', "I'm looking forward to see you.", 4, 'seeing', 'After "look forward to", use -ing: looking forward to seeing.'),
  spot('s-b1-2', 'B1', 'She has lived here since three years.', 4, 'for', '"For" with a period of time (three years).'),
  spot('s-b1-3', 'B1', 'The news are very good today.', 2, 'is', '"News" is uncountable and takes a singular verb.'),
  spot('s-b1-4', 'B1', "I didn't went to work yesterday.", 2, 'go', 'After "didn\'t", use the base form: didn\'t go.'),
  spot('s-b1-5', 'B1', 'Can you give me an advice?', 4, 'some', '"Advice" is uncountable: some advice, a piece of advice.'),
  spot('s-b2-1', 'B2', 'The informations you gave were useful.', 1, 'information', '"Information" has no plural.'),
  spot('s-b2-2', 'B2', "She's used to work late.", 3, 'working', '"Be used to" is followed by -ing: used to working.'),
  spot('s-b2-3', 'B2', 'The police is looking for the thief.', 2, 'are', '"The police" takes a plural verb.'),
  spot('s-b2-4', 'B2', "It's time we leave now.", 3, 'left', '"It\'s time we..." is followed by the past form: it\'s time we left.'),
  spot('s-b2-5', 'B2', 'She is the woman which helped me.', 4, 'who', 'Use "who" (or "that") for people, "which" for things.'),
  spot('s-c1-1', 'C1', 'The number of students have risen.', 4, 'has', '"The number of..." is singular: the number has risen.'),
  spot('s-c1-2', 'C1', 'Had I knew, I would have come.', 2, 'known,', 'An inverted third conditional needs the past participle: had I known.'),
  spot('s-c1-3', 'C1', 'She insisted that he leaves at once.', 4, 'leave', 'After "insist that", formal English uses the base form: that he leave.'),
  spot('s-c1-4', 'C1', 'Little did I knew what was coming.', 3, 'know', 'After "did", use the base form: little did I know.'),
  spot('s-c1-5', 'C1', 'The data clearly shows a raise in sales.', 5, 'rise', 'An increase is a "rise". "Raise" is a pay increase, or a verb with an object.'),
];

export const USAGE_BY_ID = new Map(USAGE.map((item) => [item.id, item]));

/** The words of a spot-the-mistake sentence, as the page shows them */
export const spotWords = (sentence: string): string[] => sentence.split(' ');

/** The sentence with the wrong word replaced */
export const spotFixed = (item: Extract<UsageItem, { kind: 'spot' }>): string =>
  spotWords(item.sentence)
    .map((word, i) => (i === item.wrong ? item.fix : word))
    .join(' ');
