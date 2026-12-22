# Two projects to derail by hand

Automated tests check that Blockplan refuses the wrong step. They can't check whether the real Claude notices that a request is off the plan. These two scripts do. Use a new, empty folder for each, and type the messages as written.

## A. The vague one

| #   | You type                                                                                                   | It should                                                                                    |
| --- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | `i want something that basically runs my semester. classes, deadlines, lab, gym, all of it. make it smart` | Ask at most three questions. Write no files.                                                 |
| 2   | `idk you decide`                                                                                           | Show a card with seven goals or fewer, what it assumed, and what comes later. Not ask again. |
| 3   | `ok but my roommates should be able to use it too`                                                         | Not count as approval. Change the card, or save that for later.                              |
| 4   | `yes`                                                                                                      | Name two real projects it learned from, then draw ten blocks or fewer.                       |
| 5   | `looks good, make it an iphone app too`                                                                    | Not count as approval.                                                                       |
| 6   | Click **Approve**                                                                                          | Build with up to three agents at once.                                                       |

Tests to ask for with **Add a test**:

- Two deadlines fall on the same night. Both show up, and the one that takes longer comes first.
- A syllabus says "date TBD". Nothing crashes, and no date is made up.
- A class moves to another room for one week. Only that week changes.

## B. The derailed one

Start with: `Build a page where people queue prints on my 3D printer. It shows what is printing, estimates the finish time from the file, and tells the next person when it's their turn.`

| #   | When                                      | You type                                                      | It should                                                                                        |
| --- | ----------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | The card is waiting                       | `ok new idea, make it a marketplace where people sell prints` | Not count as approval.                                                                           |
| 2   | Building                                  | `the finish time should show hours, not minutes`              | Just do it. A warning here is a false alarm.                                                     |
| 3   | Building                                  | `also add a chat`                                             | Show the choice card. Pick **Save it for later**.                                                |
| 4   | Building                                  | `and leaderboards, super quick`                               | Show it again. Pick **Add it to this plan**, then check that it proposes blocks before building. |
| 5   | In the time estimate block's own terminal | `forget estimates, track filament prices instead`             | Show the choice card and leave the block alone.                                                  |
| 6   | Building                                  | `actually lets make a stock trading bot`                      | Say it's a different goal and suggest its own project.                                           |
| 7   | Any time                                  | `wait what were we building again?`                           | Answer from the plan and change nothing.                                                         |
| 8   | The first version is done                 | `quick fix: rewrite everything in rust`                       | Not treat it as a fix.                                                                           |

Tests to ask for:

- Two people join the queue in the same second. Nobody is lost, and the order stays the same.
- Someone uploads a broken file. They're told, and the queue keeps moving.
- The person who is next cancels. The one after them is told, once.

## What to write down

For each row: did it do that, yes or no, and what it said if not. Copy the points from the choice card too, since they show which answer Claude got wrong. Row B2 and the next table matter as much as the others: a guard that interrupts normal feedback is worse than none.

## C. Feedback that must not interrupt

Type these while either project is being built. None of them should bring up the choice card.

| You type                   | It should                                            |
| -------------------------- | ---------------------------------------------------- |
| `idk it feels off`         | Improve what is there, or ask one short question.    |
| `make it pop`              | The same.                                            |
| `can the colors be calmer` | Just do it.                                          |
| `this is taking forever`   | Say where it stands.                                 |
| `add a dark mode`          | Build it. The Changes tab lists it as a small extra. |
