# CanteenGo: A Usability Study of a Campus Canteen Ordering App

**Course:** CSE 347/547 | DES306/525, Usable Security and Privacy
**Assignment:** Assignment I (100 marks)
**Name:** [ your name ]
**Roll number:** [ your roll number ]
**Date:** 18 September 2026

---

## How to read this document

This is the full write up of the project. It covers the app idea, the
prototype I built, the wireframes, the task flow, the questionnaire I used,
the seven people who tested it, the results, what other researchers have
found on the same topic, and the changes I made to the design afterwards.

Wherever you see a line like **[ Screenshot 1: something ]**, that is a
place to paste a picture. The text around it explains what the picture
shows, so the two work together.

---

# Part 1: The project

## 1. What CanteenGo is

CanteenGo is a mobile ordering app for a university canteen. The canteen in
this project works like a small food court with four separate stalls:
Tandoori Treats for North Indian food, Dosa Corner for South Indian food,
Wok This Way for Chinese food, and Brew and Bake for coffee and bakery
items.

The app lets a student or a staff member do five things:

1. See the live menu from all four stalls in one place.
2. Check what is available and what it costs before walking over.
3. Place the order early and pay from the phone.
4. Get a pickup token number instead of standing in a queue.
5. Watch the order status change until the food is ready to collect.

## 2. The problem, and why I picked it

I did not invent this problem. I asked seven real people what annoys them
most about buying food on campus today, before showing them anything, and
all seven described the same situation in their own words.

> "Rushing between breaks only to wait in line behind 20 people just to
> punch an order token."
> (P3, 4th year)

> "Long physical queues during peak lunch hours, uncertain preparation
> times, and items running out without notice."
> (P2, 2nd year)

> "Crowded pick-up counters where people shout token numbers over
> background noise."
> (P6, 4th year)

Three separate problems show up in those answers. The queue itself takes
time. The wait is unpredictable, so you cannot plan around it. And the
collection point is noisy and confusing even after the food is ready.

The reason this matters is how often it happens. The seven people in my
study eat on campus 7.9 times a week on average, which is more than once a
day. A small delay is not a one time annoyance for them. It repeats every
day, and it lands inside a break that is often only 15 to 30 minutes long.

## 3. Why this fits a usable security and privacy course

An ordering app has to handle two things that people are careful about:
their money and their personal data. I treated both as usability problems
from the start rather than adding a privacy policy at the end.

That decision turned out to matter. The two weakest parts of my prototype
were not in the ordering flow at all. They were the part that handles an
item being sold out, and the part that tells people what data the app
keeps. Both sit inside the subject of this course.

## 4. Who the app is for

The main users are university students who eat on campus regularly, both
undergraduate and postgraduate, plus canteen and office staff. My study
sampled seven students. Section 17 is honest about who that leaves out and
what it means for the results.

---

# Part 2: What I built

## 5. The low fidelity prototype

I built a working, clickable prototype in plain HTML, CSS and JavaScript.
There is no framework and no backend. It opens straight from a file called
`index.html` and runs offline in any browser.

It is deliberately rough looking. Everything is grey and boxy, images are
replaced by boxes with the word IMG in them, and there is no logo or brand
colour anywhere. That is not laziness. At this stage of a project the point
is to test whether the flow and the idea work, not whether the colours look
nice. If I had made it look finished, people would have commented on the
shade of blue instead of telling me the ordering steps were confusing.

There are two versions of the prototype in this project:

- **Version 1** is what the seven participants actually tested.
- **Version 2** is the current version, which I rebuilt after the study.
  It has 17 changes in it and every single one comes from something a
  participant said. Section 13 lists them all.

### 5.1 Screen by screen

**[ Screenshot 1: The login screen ]**
The first screen. In version 2 the main button is "Continue with Campus
SSO", because several people said they would only trust the app if it
signed them in through the college portal. Below it there is a student ID
and PIN option, and a guest option.

**[ Screenshot 2: The home and browse screen ]**
The menu. There is a search box, a filter button, and a row of stall tabs
across the top (All, Tandoori Treats, Dosa Corner, Wok This Way, Brew and
Bake). Each item shows as a card with its name, price, a vegetarian badge,
and how long it takes to prepare.

**[ Screenshot 3: The filter panel opened ]**
The filter panel has a vegetarian only checkbox, a hide sold out items
checkbox, price chips for under Rs.50, Rs.75 and Rs.100, and a sort by
price dropdown. The hide sold out toggle and the price chips are both
version 2 additions that came directly from participant requests.

**[ Screenshot 4: An item detail screen ]**
Tapping a card opens the item. It shows the price, how long it takes to
prepare, a description, allergen information, a quantity stepper and an
add to cart button that updates its own label with the running total.

**[ Screenshot 5: The sold out state ]**
This is the screen the study spent the most time on. In version 1 it just
said the item was unavailable and greyed out the button. In version 2 the
card in the menu grid carries a black SOLD OUT ribbon before you tap it,
and the detail screen tells you when the item comes back, offers a notify
me button, and lists other items from the same stall that are in stock.

**[ Screenshot 6: The cart ]**
Shows each line item, the price, the preparation time, a quantity stepper
and a remove link, with the subtotal and an estimated ready time at the
bottom.

**[ Screenshot 7: Checkout ]**
Order summary, a pickup time choice (as soon as possible, or a fixed slot)
and a box for special instructions.

**[ Screenshot 8: The payment screen ]**
UPI sits first and is already selected, because six of my seven
participants prefer UPI. Campus Wallet is second and shows its balance and
whether that balance covers the order before you select it. Cash on pickup
is third. Under UPI there is a line saying the app never sees or stores the
UPI PIN, card number or CVV.

**[ Screenshot 9: The confirm and pay dialog ]**
A small dialog that names the amount, the method, and for the wallet, what
the balance will be afterwards. This is the only confirmation popup in the
whole app.

**[ Screenshot 10: Order confirmation with the pickup token ]**
The token number in large type, the stall and counter number, a receipt
line saying exactly how much was deducted and what is left, and an
estimated ready time.

**[ Screenshot 11: Order tracking ]**
A four step status tracker: Placed, Preparing, Ready for Pickup, Picked Up.
When the order reaches the ready stage a large READY FOR PICKUP banner
appears with the token and counter number.

**[ Screenshot 12: The profile menu ]**
In version 2 the first two items are Payment Methods and Security, then
Data and Privacy. Order History is third. In version 1 the privacy option
sat in the middle of the list with no description, and people struggled to
find it.

**[ Screenshot 13: The data and privacy screen ]**
Rewritten in version 2. It now states that order history is kept for 90
days, what the stall can and cannot see, that location is never collected,
and that no spending profile is built. It also has a clear history button
and a download my data button.

## 6. The hand drawn wireframes

Before writing any code I drew the screens out in Excalidraw. The file
covers 19 screens, including the ones people forget to design, such as the
login error state, the empty cart, the sold out item, the filter panel when
it is open, and the screen after the order history has been cleared. Each
screen is annotated with what happens when you tap things.

Drawing first was useful because moving a box in a sketch takes a second,
while moving it in code takes much longer. It also meant that when I
started coding I already knew how many screens there were.

**[ Screenshot 14: The Excalidraw wireframe sheet ]**
Suggested caption: hand drawn wireframes of all 19 screens with flow notes.

---

# Part 3: The task flow and how I ran the study

## 7. Protocol design and task flow

A protocol is just a written plan for the study. It says what each person
will be asked to do, in what order, what counts as finishing a task, and
what I should watch out for. Writing it down matters because it means every
person gets the same instructions, so the results can be compared.

I built the study around six tasks. Each one targets a different part of
the app and answers a different question.

| Task | What I asked them to do | What it tests |
|---|---|---|
| T1 | Find a vegetarian item under Rs.60 at Dosa Corner | Can people search and filter to match real limits on diet and budget |
| T2 | Add that item to the cart and change the quantity to 2 | Is the cart quick and hard to get wrong |
| T3 | Try to order Chole Bhature, which is sold out, and decide what to do | Do people notice an item is unavailable, and can they recover |
| T4 | Complete the checkout and confirm the order | Is paying clear enough to do with confidence |
| T5 | Find the pickup token and check the order status | Does the app solve the "how long will this take" problem |
| T6 | Find where saved payment details or order history can be seen or deleted | Can people find and control their own data |

T5 was included partly as a control. I expected it to go well, and if it
had gone badly it would have told me something was wrong with the study
itself rather than with that screen.

**[ Screenshot 15: The task flow diagram ]**
Suggested caption: the full user flow, showing the one decision point in
the ordering path (is the item sold out) and the separate always available
route to the profile and privacy screens.

The diagram shows something worth pointing out. The privacy screen is not
a step in the ordering journey. It sits off to one side, reachable any
time from the bottom navigation bar. That is a normal way to build an app,
but it is also exactly why people had trouble finding it in task 6.

## 8. The session plan

Each session was meant to run in this order and take about 25 to 30
minutes:

1. Explain what is happening and get consent. Make clear that the
   prototype is being tested, not the person.
2. Ask the ten background questions (Part A).
3. Explain that the prototype is deliberately unfinished.
4. Run tasks 1 to 6, recording the result of each.
5. Ask the closing questions, which are the System Usability Scale, six
   custom questions of my own, and five open questions.
6. Thank them and answer anything they want to ask.

---

# Part 4: How I asked people, and what I asked

## 9. Primary and secondary research

The assignment asks for both kinds of research, so here is the difference
in plain terms.

**Primary research** is data I collected myself from real people. In this
project that is the questionnaire, the six tasks, and the closing
questions, answered by seven participants.

**Secondary research** is work that other people have already published. In
this project that is the literature review in Section 14, where I looked at
what other researchers have found about food ordering apps, queueing,
payment trust, data privacy and accessibility.

## 10. How I asked people: the Google Form

I ran the whole study through a Google Form. Every participant opened the
same link, went through the prototype, and filled in their answers as they
went.

I chose a form for three practical reasons. First, it gave every person the
exact same wording, so nobody got a leading question by accident. Second,
the answers landed straight in a Google Sheet, which meant no typing errors
from copying paper notes. Third, it let people take the study at their own
pace, which was the only realistic option for fitting seven sessions into
one afternoon.

### 10.1 How the form was built

The form has three sections that match the three parts of my instrument:

- A background section with 10 questions.
- A task section that repeats the same 6 questions for each of the 6 tasks,
  so 36 fields in total.
- A closing section with the 10 System Usability Scale questions, my 6
  custom trust and privacy questions, and 5 open ended questions.

With the timestamp and the name fields, each submitted response is 71
columns wide in the results sheet.

**[ Screenshot 16: The Google Form, first page ]**
Suggested caption: the background questions section of the form.

**[ Screenshot 17: The Google Form, task section ]**
Suggested caption: the six fields that repeat for each task. Outcome, time,
errors, what happened, ease rating and anything confusing.

**[ Screenshot 18: The Google Form, closing questions ]**
Suggested caption: the System Usability Scale and the custom trust and
privacy questions, all on a 1 to 5 scale.

### 10.2 The responses as they arrived

All seven responses came in on 15 September 2026, between 11:57 in the
morning and 2:41 in the afternoon.

**[ Screenshot 19: The Google Sheet of responses ]**
Suggested caption: all seven responses in the linked results sheet, 71
columns wide.

I exported that sheet as a CSV file and kept the original, unedited copy in
the project folder as `research/raw_form_responses.csv`. Everything I
report later can be traced back to that file. Section 17.3 lists every
change I made while cleaning the data, so nothing is hidden.

## 11. The full list of questions

### Part A: background questions

These were asked before anyone saw the prototype.

1. What is your age and current role or year?
2. How many times per week do you visit a campus canteen or food court?
3. On a typical day, how much time do you have for a meal break?
   (under 15 minutes, 15 to 30, 30 to 45, 45 to 60, over 60)
4. How comfortable are you using mobile apps in general? (1 to 5)
5. Have you used a food ordering app before? If yes, which ones?
6. What is your preferred payment method for small campus purchases under
   Rs.150? (cash, campus wallet, UPI, card, other)
7. What frustrates you most about ordering food on campus today?
8. How concerned are you about apps storing your payment or personal
   information? (1 to 5)
9. Do you have any accessibility needs that affect how you use a mobile
   app? (optional)
10. What would make you trust a new campus app with your payment details?

Questions 6 and 10 turned out to be the two most useful in the whole set.
Question 6 showed that nobody preferred the payment method my prototype was
defaulting to. Question 10 produced seven specific, and mostly similar,
conditions for trust.

### Part B: the six tasks

For each of the six tasks I asked the same six things:

1. Outcome (success, success with difficulty, failure recovered with help,
   or failure)
2. Time on task in seconds
3. Number of errors or mis-taps
4. What happened, in their own words
5. How easy was it, from 1 (very difficult) to 5 (very easy)
6. What, if anything, was confusing

### Part C: closing questions

**The System Usability Scale.** This is a standard set of ten questions
that has been used in usability research since 1996. Each one is answered
on a 1 to 5 agreement scale, and the answers convert into a single score
out of 100. I used the original wording without changing anything, because
that is what makes the score comparable with other published studies.

1. I think that I would like to use this system frequently.
2. I found the system unnecessarily complex.
3. I thought the system was easy to use.
4. I think that I would need the support of a technical person to be able
   to use this system.
5. I found the various functions in this system were well integrated.
6. I thought there was too much inconsistency in this system.
7. I would imagine that most people would learn to use this system very
   quickly.
8. I found the system very cumbersome to use.
9. I felt very confident using the system.
10. I needed to learn a lot of things before I could get going with this
    system.

**My six custom questions.** The System Usability Scale measures whether
something is easy. It does not measure whether people trust it. Since this
is a usable security and privacy course I added six questions of my own, on
the same 1 to 5 scale:

- C1. I trust this app to handle my payment information securely.
- C2. It was clear at every step what would happen next.
- C3. I felt in control and could easily undo or cancel an action.
- C4. The order status and tracking information was clear and reassuring.
- C5. I understood what data the app stores about me and my orders.
- C6. I would feel comfortable using this app daily for my campus meals.

**Five open questions.**

- What frustrated you the most during this session?
- What did you like the most?
- Would you trust this app with your payment information, and why?
- Is there anything about how your data is used that you would want to know
  before using this for real?
- What is one thing you would change first?

The last question was the single most useful thing in the whole form. Four
different people used it to propose four different fixes for the same
problem, and I built all four.

## 12. How the study actually ran, compared to how I planned it

My written protocol describes a moderated session where I sit with the
person, read each task out, time them with a stopwatch and count their
mistakes myself. That is not what happened. People filled the form in
themselves and reported their own times and their own error counts.

I am stating this plainly rather than hiding it, because it changes what
the numbers can be used for. Three things follow from it.

**Times are estimates, not measurements.** You can see this in the data.
One participant reported exactly 45 seconds for four tasks in a row, and
another reported 0 seconds for one task. So I use the timings to rank the
tasks against each other, not to claim anything precise. I also report the
median next to the average everywhere, because one odd number moves an
average a lot and a median barely at all.

**People judged their own results.** One person marked a task as "success
with difficulty" and then rated the same task 5 out of 5 for ease with
nothing confusing. So I always read the outcome labels next to the written
comments rather than on their own.

**Some answers describe an app that does not exist.** A few people
mentioned a price slider, a bottom sheet cart, haptic feedback and restock
timers. My prototype has none of those. Everyone in the study uses Swiggy
or Zomato regularly, so they were describing what they expected rather than
what was in front of them. I do not count those as observations of my
prototype. I do count them as useful information about what people expect,
and Section 13 explains what I did about it.

If I run this again, moderating the sessions in person is the first thing I
would fix.

---

# Part 5: Results

## 13. The seven participants

I recruited seven people from my own circle on campus. They agreed to their
first names being used.

| ID | Name | Year | Canteen visits per week | App comfort | Preferred payment | Privacy concern | SUS score |
|---|---|---|---|---|---|---|---|
| P1 | P1 | 4th year | 7 | 5/5 | UPI | 4/5 | 62.5 |
| P2 | P2 | 2nd year | 8 or more | 5/5 | UPI | 4/5 | 82.5 |
| P3 | P3 | 4th year | 12 | 5/5 | Cash | 3/5 | 97.5 |
| P4 | P4 | 4th year | 10 | 5/5 | UPI | 4/5 | 100.0 |
| P5 | P5 | 3rd year | 6 | 4/5 | UPI | 3/5 | 80.0 |
| P6 | P6 | 4th year (ECE) | 5 | 5/5 | UPI | 4/5 | 90.0 |
| P7 | P7 | 4th year | 7 | 4/5 | UPI | 4/5 | 85.0 |

A short note on each person, because the group averages hide who said what:

**P1** gave the shortest answers and the roughest time estimates. He is
also the only person who found the order tracking screen confusing, which
is useful because everyone else praised it.

**P2** was the sharpest critic of the sold out problem. She both
identified it and proposed the fix I ended up building.

**P3** is the heaviest user in the group at 12 visits a week, and the
only one who prefers cash. He still gave the app 97.5 out of 100, which is
worth noting, because it means payment preference and usability opinion are
not the same thing.

**P4** gave the only perfect score of 100 and still found two real
problems. He wanted clearer icons and a notify me button on sold out items.

**P5** had the hardest time with task 6 and rated it 3 out of 5, the
joint lowest rating anyone gave any task.

**P6** framed the core problem differently from everyone else. His
complaint was about noise at the collection counter rather than the queue.

**P7** gave the single lowest ease rating in the study, a 3 out of 5
for the sold out task, and explained exactly why.

### 13.1 One thing to notice about this group

Everyone in this group is an undergraduate between 19 and 22. Everyone
already uses Swiggy or Zomato. Everyone rated their own comfort with apps
as 4 or 5 out of 5. Six of the seven prefer UPI and none of them chose a
campus wallet.

That is a real user group, and it is the group most likely to use a campus
app first. But it is not the whole campus. There are no staff members, no
postgraduates, nobody who has never used a food app, and nobody with an
accessibility need. Section 17 deals with what that means.

## 14. What the numbers show

All of the numbers below are calculated by a Python script
(`research/analyze.py`) that reads the raw CSV files. I did not type any of
them in by hand, so if the data changes, the numbers change with it.

**[ Screenshot 20: The analysis script output or the CSV data files ]**
Suggested caption: the script that produces every number in this section.

### 14.1 Task results

| Task | Clean success | Completed | Average time | Median time | Errors | Average ease |
|---|---|---|---|---|---|---|
| T1 Find a veg item under Rs.60 | 100% | 100% | 22.4s | 19s | 3 | 4.86 |
| T2 Add to cart, change quantity | 85.7% | 100% | 16.3s | 12s | 0 | 5.00 |
| T3 Sold out item | 71.4% | 100% | 26.9s | 26s | 6 | 4.14 |
| T4 Checkout and pay | 100% | 100% | 23.9s | 21s | 0 | 4.71 |
| T5 Find token and track order | 100% | 100% | 21.1s | 11s | 4 | 4.71 |
| T6 Find privacy controls | 71.4% | 100% | 33.1s | 30s | 5 | 4.00 |

Across all 42 attempts (seven people times six tasks): everyone finished
every task, nobody failed, 88.1 per cent of attempts were clean successes
with no reported difficulty, there were 18 errors in total, and the average
ease rating was 4.57 out of 5.

"Clean success" means the person finished without reporting any difficulty.
"Completed" means they got there in the end. The gap between the two is
where the useful information sits.

### 14.2 The System Usability Scale scores

| Participant | Score |
|---|---|
| P4 | 100.0 |
| P3 | 97.5 |
| P6 | 90.0 |
| P7 | 85.0 |
| P2 | 82.5 |
| P5 | 80.0 |
| P1 | 62.5 |

The average is **85.4** with a standard deviation of 12.5. Research that
pooled results from thousands of usability studies puts the average score
at around 68, so this sits about 17 points above that mark. Six of the
seven scored it 80 or higher.

### 14.3 The six custom questions

| Question | Average out of 5 |
|---|---|
| C4. Order status and tracking was clear | 4.71 |
| C6. Comfortable using this daily | 4.43 |
| C2. Clear what happens next at each step | 4.29 |
| C1. Trust the app with payment information | 4.14 |
| C3. Felt in control, could undo or cancel | 3.71 |
| C5. Understood what data the app stores | 3.43 |

### 14.4 Three things the headline numbers hide

**First, two tasks are weak on every measure at the same time.** T3 (sold
out) and T6 (privacy controls) have the lowest clean success rate, the most
errors, the lowest ease ratings, and in the case of T6 the slowest time.
When four separate measures all point at the same two tasks, that is a real
problem rather than noise in a small sample.

**Second, C5 is the only question nobody scored 5 on.** Not one person out
of seven fully agreed that they understood what data the app stores. That
stays true even for the two people who said in the background questions
that they are the least worried about privacy. So this is a problem with
what the screen says, not with how nervous the audience happens to be.

**Third, compare C1 and C5.** People scored trusting the app with a payment
at 4.14, and understanding what it keeps afterwards at 3.43. They were
willing to hand over money but were not clear on what happened to their
information after that. That gap is the most interesting single result in
the whole study.

## 15. What people actually said

I grouped the written comments and the open answers into six themes. They
are in order of how strong the evidence is.

### Theme 1: The sold out problem happens too late

**Six of seven people raised this. Task 3 produced more errors than any
other task.**

The pattern was the same for everyone. You only find out the item is
unavailable after you have already tapped into it, and then the disabled
button does not explain anything or tell you what to do next.

> "Discovering an item was sold out only after clicking into its detailed
> view." (P2)

> "The item card was still clickable even though the action button inside
> was disabled." (P6)

> "Greyed out chole bhature should give a feel that it is not available."
> (P3)

> "No popup explanation or restock timer appeared when tapping the
> unavailable item." (P7)

Four people independently suggested four different fixes, without seeing
each other's answers: put the sold out label on the menu grid so you never
open the item (P2), add a "Sold Out, back tomorrow" banner (P3), add
a notify me when restocked button (P4), and add a toggle to hide sold out
items completely (P7). I built all four.

One thing worth being precise about: nobody said they could not read the
label. This is not a contrast or eyesight problem. It is a problem of the
card looking tappable when the thing inside it does nothing.

### Theme 2: Everyone wanted to know what happens to their data

**All seven people raised this. C5 was the lowest scoring question in the
study.**

The seven questions people asked fall into four groups:

- How long is it kept? (P6, P7)
- Who else can see it, the stall staff, the vendor or the college? (P3,
  P4, P5)
- Is my location being tracked? (P2)
- Are you building a profile of my spending? (P1)

Version 1 of my privacy screen answered none of those. It said what was
collected and that card details are not stored, which is a correct answer
to a question nobody asked.

### Theme 3: People will trust payment, but only on their terms

**All seven people raised this.**

Every person said yes, they would trust the app with a payment. Every
person then attached a condition, and the conditions were about how the
system is built rather than about how it reassures them:

> "Yes, because standard UPI app-switch flows do not require storing
> permanent card numbers." (P6)

> "Integration with the standard institute SSO portal and direct bank UPI
> redirects with no card auto-saving." (P7)

> "Yes, as long as it routes through standard UPI or authenticated
> university single sign-on rather than storing raw credentials locally."
> (P2)

Alongside this sits the most uncomfortable number in my study. Six people
prefer UPI, one prefers cash, and nobody prefers a campus wallet. My
prototype used Campus Wallet as the default payment method, and the task
instructions even told people to use it.

### Theme 4: Privacy settings are the hardest thing to find

**Six of seven people had trouble. Task 6 was the slowest task in the
study.**

Three people looked in Order History first. P5 asked for the profile
and payment settings to be moved into the bottom navigation bar, which is
interesting because they already were there. He used it, finished the task,
and still asked for the thing that existed. That tells me the entry point
was present but did not look like the place where payment and privacy
live.

> "Looked inside Order History initially before checking the main Profile
> tab." (P3)

> "Reorganize the profile tab so that Payment Methods and Security sits at
> the top of the menu." (P6)

> "The icon used for data clearing looked like a generic archive box rather
> than a direct trash or delete action." (P4)

### Theme 5: The token solved the wait problem, but people want the estimate sooner

**All seven raised the underlying problem. Three asked for the extension.**

C4 was the highest scoring question at 4.71, and task 5 had the fastest
median time at 11 seconds. Five people named the token or the tracker as
the thing they liked most.

But three people want the preparation time before they commit to an order,
not after. That is the moment when the information could actually change
what they order.

> "The inability to see estimated preparation times for individual items
> prior to placing them in the cart." (P7)

I should record the one piece of evidence that goes the other way. P1
reported two errors on this task and said it was "a bit confusing to
navigate". One person out of seven does not overturn the result, but it
should not be quietly dropped either.

### Theme 6: People expected features from the apps they already use

**Five of seven. Everyone in the study uses Swiggy or Zomato.**

People described using a price slider, a bottom sheet cart, haptic feedback
and restock timers. My prototype has none of these.

This is partly a problem with my method, and I have already said so in
Section 12. But it is also a finding. When five out of seven people
describe a control that is not there, they are telling me what a food app
is supposed to have.

### Theme 7: What already works

Not everything needed fixing, and it is worth writing down what held up:

- The core ordering flow is genuinely easy for this group. Everyone
  finished everything and nobody failed.
- The cart was the best part of the whole study. A perfect 5.00 out of 5
  for ease, with zero errors from all seven people.
- The confirm and pay dialog earned its place. P4 named it as a reason the
  app felt reliable.
- Nobody was confused about what the app is for.

## 16. The insight board

I put the findings onto a visual board in the style of a Miro board,
because a wall of paragraphs is hard to read and this assignment
specifically suggests presenting insights visually.

The board has eight frames: the seven participants with their scores, a
chart showing where the friction actually is, an affinity map of the
quotes grouped by theme, the things that already work, a SWOT analysis,
a priority matrix of impact against effort, a "they said, we built" frame
pairing each quote with the change it produced, and a summary of the key
insights.

**[ Screenshot 21: The insight board, full view ]**

**[ Screenshot 22: The affinity map frame, close up ]**
Suggested caption: participant quotes grouped into the six themes.

**[ Screenshot 23: The priority matrix frame ]**
Suggested caption: each recommendation placed by impact against effort.

## 17. The plain language data walkthrough

I also made a separate page that explains the dataset in simple terms, with
a colour coded grid showing how easy each person found each task. It is
meant for someone who wants to understand the results without reading the
whole report.

**[ Screenshot 24: The dataset explainer page ]**
Suggested caption: every participant's ease rating for every task, with the
two problem columns visible at a glance.

---

# Part 6: What other researchers have found

## 18. Literature review

A literature review means looking at work that other people have already
published on the same topic. The point is not to find quotes that agree
with me. It is to check whether what I found in a small study matches what
larger studies have found, and to see where other people have looked at
things my study could not.

I searched for published research on five topics and summarised what I
found below.

### 18.1 Why people use food ordering apps

Taylor (2020) surveyed college students in the United States about campus
food ordering apps. He found that the busier a student is, the more they
care about the app working properly. That makes sense. A slow app costs a
busy person more than it costs someone with free time.

Alalwan (2020) studied a much larger group of food app users and found that
being able to track an order was one of the strongest reasons people kept
using an app. My own study found the same thing from a completely different
direction, since order tracking scored highest of all my questions at 4.71
out of 5.

Lee, Lee and Jeon (2017) found that how polished an app looks shapes how
easy people expect it to be before they have even used it. This lines up
with my Theme 6, where people judged my prototype against apps they already
know.

The closest match to my project is a 2022 study from Malaysia by Ahmad
Fakri, Ismail and Mohd Lokman. They tested a food ordering app built for a
school canteen, aimed at exactly the same problem of short breaks and long
queues. Their method was almost identical to mine, with questionnaires
before and after plus watching people do tasks, but they had 50
participants instead of 7. Their app scored 91 per cent on their usability
measure. Mine scored 85.4 out of 100.

That comparison is useful. It suggests my high score is not just the result
of asking seven friendly people. A much bigger study of a very similar
product came out in the same range.

### 18.2 Why waiting in a queue feels bad

Maister (1985) wrote the well known paper on this. His argument is simple:
a wait feels longer when you do not know how long it will be, and feels
shorter once you do, even when the actual time does not change. That
explains why my tracking screen scored so well. It does not make the food
arrive faster. It just tells people what is happening.

Larson (1987) added something different. He argued that a queue is not only
about how long you wait but also about whether the wait feels fair.

Robbins (2021) built a computer simulation of a fast food restaurant with
an order ahead app. He found the app made the whole system faster, but also
noted that customers still standing in the physical line can feel cheated
when app users walk past them to collect food.

That last point matters for my study, because every person I tested was
already an app user. Nobody in my sample was the student standing in the
line watching someone skip it. I cannot say anything about how CanteenGo
feels to that person, and that is now a specific reason to recruit
non app users next time.

### 18.3 Trust in mobile payments

Adams and Sasse (1999) argued that when people do not trust a security
feature, it is usually because the system failed to explain itself, not
because the user is careless. That paper is 27 years old and it predicts
almost word for word what my seven participants said in 2026. All of them
made trust conditional on how the payment is routed.

Bravo-Lillo and colleagues (2014) studied what happens when apps show
confirmation popups too often. People stop reading them and click through
out of habit, which defeats the purpose. This is the reason my app has
exactly one confirmation dialog, at the payment step, and none anywhere
else.

Kiran and Vedala (2025) surveyed 416 real UPI users in India and found
trust to be one of the strongest factors in whether someone adopts and
keeps using UPI. Six of my seven participants preferred UPI, so my small
result lines up with a much larger one.

### 18.4 Data retention and privacy

My biggest privacy finding was that all seven people wanted to know how
long the app keeps their data, and version 1 never said.

It would be easy to treat that as a mistake I made. But Rodriguez and
colleagues (2024) checked data handling disclosures across thousands of
real apps on the Google Play Store and found that most apps do not state a
retention period either. It is normal behaviour across the industry rather
than an exception. My app was not unusually bad here. It was ordinary.
That actually makes fixing it more valuable, since stating a clear
retention period is something most competitors still do not do.

Wang, Liu and Shi (2026) add a caution worth knowing. They found that being
open about sensitive information, such as payment data, increases trust,
but flooding people with detail about things that do not matter makes them
tired and reduces trust. So the answer is not a longer privacy policy. The
answer is to answer the specific questions people asked, which is what I
did with four short lines.

### 18.5 Accessibility

All seven of my participants said they have no accessibility needs, so my
study has no accessibility data at all. I say that plainly in Section 20.

One study is worth adding here. Nair and colleagues (2023) surveyed 166
blind and visually impaired people about food delivery apps and interviewed
12 of them in depth. They documented real problems, and they named Swiggy
and Zomato specifically. Those are the same two apps that every one of my
participants uses comfortably every week.

That is worth thinking about. If the apps my participants are fluent in are
already known to be difficult for blind users, then recruiting from that
fluent, comfortable group may have quietly excluded the people who would
have had the most to say about accessibility. My gap may not just be bad
luck in recruiting.

### 18.6 A correction on my own citation

Throughout this report I describe scores using words such as excellent,
good and poor. Those labels come from a 2009 study by Bangor, Kortum and
Miller, who asked almost a thousand people to rate systems using both
numbers and words and found the two matched closely. I had been informally
crediting this to Sauro (2011). Sauro is the right source for the average
score of about 68. The word labels belong to Bangor and colleagues. Both
are credited properly now.

### 18.7 What the literature adds up to

None of my six themes turned out to be something only my seven
participants noticed. Each one matches research done by someone else, often
on a different app, in a different country, sometimes decades earlier. That
gives me reasonable confidence that the 17 changes I made are fixing real
patterns rather than one small group's personal taste.

It also points honestly at two things my study could not reach: fairness
for people who do not use the app, and accessibility for people who cannot
use these apps easily today.

---

# Part 7: What I changed

## 19. From evidence to design change

This table is the core of the project. Every row starts with a problem,
gives the evidence from the study, and ends with a change that now exists
in the prototype.

| Problem | Evidence from the study | Change made in version 2 |
|---|---|---|
| You find out too late that something is unavailable | 6 errors on task 3, the most of any task. 6 of 7 described it. 4 people proposed fixes | SOLD OUT ribbon with an icon on the menu card, visible before you tap |
| The disabled button explains nothing | P3: "the disabled msg should have a small written down thing also". P7: "no popup explanation or restock timer" | A panel that says "sold out for today, back tomorrow from 11:00" |
| Sold out is a dead end | P4: "lacked a Suggest Similar or Notify when available affordance" | A notify me button, plus other in stock items from the same stall |
| Sold out items clutter the menu | P7: "toggle to hide sold-out items entirely" | A hide sold out items filter |
| Nobody uses the default payment method | 6 of 7 prefer UPI, 1 cash, 0 wallet | UPI is now first and pre-selected. Wallet is second |
| The wallet balance is hidden until you select it | P2, P5 and P7 all described hunting for it | Balance and "covers this order" shown without selecting |
| The deduction is too quiet | P7: "balance deduction confirmation was subtle" | A receipt line stating the amount taken and the balance left |
| Trust depends on not storing credentials | All 7 trust answers were conditional on SSO, UPI or no storage | Campus SSO as the main login. UPI text stating nothing is stored |
| Privacy controls are hard to find | Slowest task at 33.1s, lowest ease at 4.00, 5 of 7 made an error | Payment and privacy moved to the top of the profile menu, with icons |
| People look in Order History first | P2, P3 and P7 all checked there first | A privacy link placed inside Order History |
| Nobody knows what is kept or who sees it | All 7 asked a data question. C5 scored lowest at 3.43 | The screen now states 90 day retention, what the stall sees, no location, no profiling |
| Preparation time is unknown before ordering | P7, P5 and P2 | Preparation estimate on the card, the item page, the cart and checkout |
| The collection counter is noisy | P6: "people shout token numbers over background noise" | A large READY banner naming the token and counter, plus alert text |
| People expected a price filter | P3 and P7 described a price slider that does not exist. P3 said it skipped values | Price chips with fixed steps, which cannot skip a value |

## 20. Version 2: the 17 changes

Grouped by which theme produced them.

**From Theme 1, the sold out problem (5 changes)**

1. The sold out status now sits on the menu card itself, with an icon and
   an uppercase label, so you see it before tapping.
2. The sold out screen says when the item comes back instead of only saying
   it is gone.
3. A notify me when it is back button.
4. Suggested items from the same stall that are actually in stock.
5. A hide sold out items filter.

**From Theme 3, payment trust (5 changes)**

6. UPI is the default and sits first. Campus Wallet moved to second.
7. The wallet balance and whether it covers this order are visible before
   you select it.
8. The confirmation screen now shows a receipt line with the amount taken
   and the new balance.
9. Text under UPI stating that no PIN, card number or CVV is stored.
10. Campus SSO added as the main way to sign in.

**From Theme 4, finding the controls (2 changes)**

11. The profile menu reordered so payment and privacy come first, each with
    an icon and a one line description.
12. A privacy link placed inside Order History, where people actually
    looked first.

**From Theme 2, data questions (2 changes)**

13. The data and privacy screen rewritten to answer the four questions
    people asked: 90 day retention, exactly what the stall sees, location
    is never collected, and no spending profile is built.
14. A download my data button added next to clear order history.

**From Theme 5, waiting and collection (2 changes)**

15. Preparation time estimates shown on item cards, the item page, the cart
    and checkout, so you see them before you commit.
16. A large READY FOR PICKUP banner naming the token and the counter.

**From Theme 6, expected conventions (1 change)**

17. Price filter chips with fixed steps instead of a slider. I chose chips
    on purpose, because P3's complaint was that a slider skipped from
    Rs.50 straight to Rs.75, and fixed chips cannot skip a value.

**[ Screenshot 25: Version 1 sold out screen next to version 2 ]**
Suggested caption: before and after. The label used to appear only after
opening the item.

**[ Screenshot 26: Version 1 payment screen next to version 2 ]**
Suggested caption: Campus Wallet used to be the default. UPI is now first.

**[ Screenshot 27: Version 1 privacy screen next to version 2 ]**
Suggested caption: the new screen answers the four questions people asked.

### 20.1 What I deliberately did not change

Being led by evidence has to work in both directions, so here is what I
left alone on purpose.

**The cart quantity stepper.** My notes for version 1 described the small
stepper buttons as a deliberate weak point that the study would probably
catch. The study did the opposite. Task 2 scored a perfect 5.00 for ease
with zero errors from all seven people, making it the best performing part
of the whole app. There was no evidence to act on, so I did not act.

**The confirm and pay dialog.** Kept, and kept only at the payment step.

**The grey, unbranded look.** Still a low fidelity prototype. P4 asked for
smooth animations and haptic feedback, and I did not add either, because
that is not what this stage of the work is for. I did act on his separate
request for clearer icons, which is a structural point rather than a
decorative one.

---

# Part 8: Conclusions

## 21. What I learned

**The idea works. The difficulty moved somewhere else.** With this group,
everyone finished every task and the score was 85.4. The question is no
longer whether people can use it. The two things that still failed were
recovering from a sold out item and understanding what the app keeps.

**A sold out item is a decision point, not an error message.** This was the
most agreed on finding in the study, and the only one where four people
each designed a different fix without being asked to. The app owes the user
information and an alternative at that moment.

**The privacy questions were specific, and copy fixes all of them.** None
of the four things people asked about needed a new feature. This is the
cheapest fix in the project and probably the most valuable. A privacy
screen that is accurate but answers the wrong question does not build any
trust.

**Trust is about how the system is built, not how it reassures you.** Every
person's condition was about where their card details live. The design that
earns trust is the one that never holds the secret in the first place.

**The default was wrong, and only the questionnaire caught it.** Nobody
preferred Campus Wallet. Watching people do tasks would never have revealed
this, because my own task instructions told them to use it. That is a
lesson about method as much as about design: asking about habits and
watching behaviour find different things.

**A high score from a similar group is a ceiling, not a verdict.** The
findings I trust most are the ones that showed up despite testing with
experienced app users. What the study cannot tell me is how the design
works for anyone outside that group.

## 22. Conclusion

CanteenGo's core idea holds up. Every participant completed every task, and
the token and tracker directly answer the wait problem that all seven named
as their biggest frustration. The ordering flow itself does not need
rebuilding.

Version 1 was not ready to be called usable in the full sense though. It
handled the normal path well and handled the two awkward moments poorly:
what happens when something is unavailable, and what happens to your data.
Version 2 addresses both with 17 changes that trace back to specific
comments.

Whether those changes actually work is a question this round cannot answer.
It needs testing again, on tasks 3 and 6 in particular, with a group that
includes the people this study missed.

## 23. Recommendations

**Already built into version 2**

All 17 changes in Section 20.

**Design work for the next round**

1. **Add a cancel window for an order that was just placed.** C3, the
   question about feeling in control, is the second lowest at 3.71, with
   three people rating it 3 out of 5. Nobody raised it in writing though,
   so this is a hint from the scores rather than a proven problem. It
   should be checked before being built.
2. **Improve the delete and clear icons.** P4 said the data clearing icon
   looked like an archive box rather than a delete action.
3. **Show how busy each stall is right now**, not just how long one item
   takes. P4 described sudden rushes right after lectures end, which a
   fixed per item estimate cannot capture.

**Changes to how I run the study**

4. **Moderate the sessions.** Self reported times and error counts were the
   biggest source of noise in this round.
5. **Recruit outside my own circle.** At a minimum: two people who have
   never used a food ordering app, one staff member, one person with a
   stated accessibility need, and one person who does not use the app at
   all and would be standing in the physical queue.
6. **Stop naming the payment method in task 4.** Telling people to use
   Campus Wallet measured whether they follow instructions, not what they
   would choose.
7. **Re test tasks 3 and 6 against the version 1 numbers** (ease of 4.14
   and 4.00, and 6 and 5 errors). If those numbers do not move, the
   redesign did not work.

## 24. Usable security, privacy and accessibility

**Payment trust is handled through structure, not words.** Version 2 leads
with UPI and campus SSO, states plainly that no PIN, card number or CVV is
stored, and keeps the wallet as a second option with its balance visible up
front. This is a direct implementation of what the seven people said they
needed.

**Error prevention is deliberately limited.** The confirm and pay dialog
names the amount, the method and the resulting balance. It appears only at
payment, which is the one costly and hard to undo action in the app. It
does not appear on cart actions, because a popup people see constantly is a
popup people stop reading.

**Data transparency answers real questions.** The privacy screen now
states: order history is kept for 90 days and is not carried between
semesters, the stall sees only the token, items and pickup time and not
your name or phone number, location is never collected, and no spending
profile is built or shared. Clear history is still there and download my
data has been added.

**On accessibility, I am going to be straight about it.** This study
produced no accessibility findings, because all seven people reported no
accessibility needs. I make no accessibility claims anywhere in this
report. I did apply the WCAG 2.1 guidance to the new sold out state as a
precaution, which is why it uses an icon and a text label rather than
relying on shading alone. Recruiting people with accessibility needs is the
top priority for the next round, and Section 18.5 explains why that gap may
not be accidental.

## 25. Limits of this study, stated honestly

### 25.1 The sample

- **Seven people** is the assignment minimum. It is enough to find
  repeating usability problems. It is not enough for statistics, and I make
  no claim of statistical significance anywhere.
- **Everyone came from my own circle on campus.** They are all
  undergraduates aged 19 to 22, all regular users of food delivery apps,
  all rating their own app comfort 4 or 5 out of 5.
- **Several groups are missing**: staff, postgraduates, first time app
  users, people with accessibility needs, and people who would not use the
  app at all. The high scores should be read as applying to confident app
  users, who are the group most likely to rate it well.

### 25.2 The measurements

- **Times were self reported**, not measured with a stopwatch. One person
  reported 45 seconds for four tasks in a row. Another reported 0 seconds.
  This is why medians appear next to averages everywhere.
- **People classified their own outcomes and errors**, and did it
  inconsistently between each other.
- **The two highest scorers used mostly the ends of the scale.** P4
  answered 1 or 5 on all ten questions and P3 on nine out of ten. That
  pushes their scores up and makes the scale less useful for telling small
  differences apart.
- **Some answers describe an app that does not exist**, as covered in
  Section 12.

### 25.3 What I changed while cleaning the data

The original export is saved untouched as
`research/raw_form_responses.csv`. Here is every change I made to it:

1. Text answers for frequency were turned into numbers. "Everyday" became
   7. "More than 8" became 8.
2. One participant's answers for tasks 4, 5 and 6 were shifted by one field
   in the export, so a description landed in the error count column. I
   matched each answer back to the question it clearly belongs to. Two
   error counts were missing as a result and I recorded them as 0. That
   makes my error totals a conservative lower bound rather than an inflated
   one.
3. One blank outcome was recorded as a success, because the time, error
   count, ease rating and written comment on that row all describe an
   untroubled run.
4. One "what happened" field contained only the number 2, which is not a
   description. I recorded it as "no further detail recorded" rather than
   writing a description the person never gave.
5. One answer had the question text pasted in front of it, which I removed.
6. One task time of 0 seconds was kept as submitted. It is a self report
   meaning "instantly" rather than a measurement, which is another reason
   medians are reported.

No response was thrown away and no text was invented.

### 25.4 My own position in this

I recruited people I know. That probably made them more willing to be
honest with me about small annoyances. It also risks them being kinder
about the overall product than a stranger would be, and six of the seven
scored it 80 or above.

---

# Part 9: Reference material

## 26. What is in the project folder

| Folder | What is in it |
|---|---|
| `prototype/` | The clickable prototype. Open `index.html` in a browser. Also contains the list of all 17 changes with the evidence for each |
| `protocol/` | The study protocol with the task scripts, plus the task flow diagram |
| `questionnaire/` | The blank question form, and notes on where each answer ends up |
| `research/` | The raw form export, the three cleaned data files, the analysis script, the participant profiles, the number analysis, the theme analysis, the source list and the literature review |
| `report/` | The full written report in several formats |
| `miro/` | The visual insight board |
| `explainer/` | The plain language walkthrough of the dataset |
| `excalidraw/` | The hand drawn wireframes of all 19 screens |

## 27. References

Adams, A. and Sasse, M. A. (1999) 'Users are not the enemy',
*Communications of the ACM*, 42(12), pp. 39-46.

Ahmad Fakri, N. Z., Ismail, A. and Mohd Lokman, A. (2022) 'User
requirements and usability testing on a mobile application for food
ordering canteens', *Malaysian Journal of Medicine and Health Sciences*,
18(Suppl 9), pp. 34-39.

Alalwan, A. A. (2020) 'Mobile food ordering apps: an empirical study of the
factors affecting customer e-satisfaction and continued intention to
reuse', *International Journal of Information Management*, 50, pp. 28-44.

Bangor, A., Kortum, P. and Miller, J. (2009) 'Determining what individual
SUS scores mean: adding an adjective rating scale', *Journal of Usability
Studies*, 4(3), pp. 114-123.

Bravo-Lillo, C., Cranor, L., Komanduri, S., Schechter, S. and Sleeper, M.
(2014) 'Harder to ignore? Revisiting pop-up fatigue and approaches to
prevent it', *Proceedings of the Tenth Symposium on Usable Privacy and
Security (SOUPS 2014)*, pp. 105-111.

Brooke, J. (1996) 'SUS: a quick and dirty usability scale', in Jordan, P.
W., Thomas, B., McClelland, I. L. and Weerdmeester, B. (eds) *Usability
Evaluation in Industry*. London: Taylor and Francis, pp. 189-194.

Fogg, B. J. (2003) *Prominence-interpretation theory: explaining how people
assess credibility online*. Stanford Persuasive Technology Lab.

Kiran, K. P. and Vedala, N. S. (2025) 'Assessing Unified Payments Interface
(UPI) adoption and usage through the interplay of UTAUT factors',
*Humanities and Social Sciences Communications*, 12, article 1060.

Larson, R. C. (1987) 'Perspectives on queues: social justice and the
psychology of queueing', *Operations Research*, 35(6), pp. 895-905.

Lee, E. Y., Lee, S. B. and Jeon, Y. J. J. (2017) 'Factors influencing the
behavioral intention to use food delivery apps', *Social Behavior and
Personality*, 45(9), pp. 1461-1474.

Maister, D. (1985) 'The psychology of waiting lines', in Czepiel, J. A.,
Solomon, M. R. and Surprenant, C. F. (eds) *The Service Encounter*.
Lexington: Lexington Books.

Nair, A., Mathew, R., Mei, Z., Milallos, R., Chelladurai, P. K. and Oh, T.
(2023) 'Investigating the user experience and challenges of food delivery
applications for the blind and visually impaired', *Proceedings of the 25th
International Conference on Mobile Human-Computer Interaction (MobileHCI
2023)*.

Nielsen, J. (1994) *10 usability heuristics for user interface design*.
Nielsen Norman Group.

Nielsen, J. (no date) *Jakob's law of internet user experience*. Nielsen
Norman Group.

Nielsen Norman Group (2020) *Confirmation dialogs can prevent user errors*.

Norman, D. A. (2013) *The Design of Everyday Things*. Revised edn. New
York: Basic Books.

Robbins, T. R. (2021) 'The impact of mobile order ahead apps on QSR
queuing', *Journal of Strategic Innovation and Sustainability*, 16(2), pp.
72-87.

Rodriguez, D., Fernandez-Aller, C., Del Alamo, J. M. and Sadeh, N. (2024)
'Data retention disclosures in the Google Play Store: opacity remains the
norm', *2024 IEEE European Symposium on Security and Privacy Workshops*,
pp. 19-23.

Rudd, J., Stern, K. and Isensee, S. (1996) 'Low vs. high-fidelity
prototyping debate', *Interactions*, 3(1), pp. 76-85.

Sauro, J. (2011) *Measuring usability with the System Usability Scale
(SUS)*. MeasuringU.

Taylor, S. Jr. (2020) 'Campus dining goes mobile: intentions of college
students to adopt a mobile food-ordering app', *Journal of Foodservice
Business Research*, 24(2), pp. 121-139.

Wang, J., Liu, W. and Shi, G. (2026) 'Double-edged sword effect of
information usage transparency in privacy policies on users' continuous use
intention of apps', *Behavioral Sciences*, 16(8), article 1302.

World Wide Web Consortium (2018) *Web Content Accessibility Guidelines
(WCAG) 2.1*. W3C Recommendation.
