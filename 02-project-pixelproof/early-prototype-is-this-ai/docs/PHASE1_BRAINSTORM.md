# 🔍 "Is This AI?" — A Private, Offline AI-Image Checker

**Course:** CSE 347/547 · DES 306/525 — Usable Security and Privacy (IIIT-Delhi, Monsoon 2026)
**What this file is:** our Phase 1 brainstorm. It covers the problem, the ways we could build the tool, the user studies, requirements, prototypes, evaluation, and the research papers behind it, each explained in plain words.
**Last updated:** 30 September 2026

> [!NOTE]
> **How to read this file**
>
> - Start with **[The whole plan in 60 seconds](#tldr)**, then jump to your part using the contents list.
> - The diagrams are written in *Mermaid*. They show as pictures on GitHub, and in VS Code if you install the **"Markdown Preview Mermaid Support"** extension.
> - Jargon is explained in the **[Glossary](#s15)** at the end.
> - Papers are marked ✅ (checked online while writing this) or ⚠️ (well known, but written from memory, so double-check before citing).

---

<a id="tldr"></a>

## ⚡ The whole plan in 60 seconds

1. **Goal:** a user opens any image. The app says whether it *may* be AI-generated. Everything runs **on the user's own laptop, offline**.
2. **The honest truth:** nobody can reliably detect AI images of unknown origin, not even big tech companies. Detectors that score 95%+ in papers often fail on real-world images, especially ones compressed by WhatsApp.
3. **So our real contribution is the human side:** giving people an *uncertain* answer that they understand, don't over-trust, and can act on, while keeping their images private.
4. **What we'll build:** an offline desktop app that combines three checks:

   - ① file metadata and Content Credentials
   - ② a small AI detector we train on top of CLIP
   - ③ an image-quality checkle of three answers:

   **🔶 Signs of AI found** · **❔ Can't tell** · **🔷 No signs of AI found (this is not proof it's real)**
5. **Phase 1 plan:** interviews → survey with a "spot the AI" quiz → requirements → paper and Figma prototypes → prototype tests using pre-scripted ("Wizard of Oz") results.
6. **The metric that matters most:** do people make *better* decisions with our tool than without it, and do they notice when it's wrong?
7. **Scope sentence we can safely commit to:** see [§10](#s10).

---

## 📑 Contents


| #  | Section                                    | Who should read it closely                |
| ---- | -------------------------------------------- | ------------------------------------------- |
| 0  | [How this fits the course](#s0)            | Everyone                                  |
| 1  | [Understanding the problem](#s1)           | Everyone                                  |
| 2  | [Four ways to build it](#s2)               | ML / detector people                      |
| 3  | [Our recommendation](#s3)                  | Everyone                                  |
| 4  | [The usable security & privacy angle](#s4) | Everyone (this is what the course grades) |
| 5  | [Phase 1 user studies](#s5)                | User-research people                      |
| 6  | [Requirements](#s6)                        | Everyone                                  |
| 7  | [Prototypes](#s7)                          | UX / design people                        |
| 8  | [Evaluation](#s8)                          | ML + user-research people                 |
| 9  | [Risks & fallbacks](#s9)                   | Everyone                                  |
| 10 | [Scope statement](#s10)                    | Everyone                                  |
| 11 | [Open questions](#s11)                     | Everyone                                  |
| 12 | [Research papers explained](#s12)          | Everyone (use the "who reads what" table) |
| 13 | [Tools & datasets cheat sheet](#s13)       | Builders                                  |
| 14 | [Beginner pitfalls checklist](#s14)        | Everyone                                  |
| 15 | [Glossary](#s15)                           | Whenever a word is confusing              |

---

<a id="s0"></a>

## 🧭 0. How this plan fits the course

Lecture 1 describes the group project as: *"Design, conduct, and analyze a pilot user study in usable privacy or security."* This is how our plan maps onto the course's project parts:


| Course project part (Lecture 1)         | What the course asks for                                                                         | Where it's covered here                         |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **Part 0:** Topic definition            | Team and topic ("pick a population and a technology")                                            | [§10 Scope](#s10), [§11 Questions](#s11)      |
| **Part 1:** Understanding the problem   | Tasks, users, environment, social context, implications for design                               | [§1](#s1), [§4](#s4), [§5 Studies 1–2](#s5) |
| **Part 2:** Design alternatives         | Storyboards and mock-ups for*multiple different* designs                                         | [§7](#s7)                                      |
| **Part 3:** Prototype & evaluation plan | A more detailed prototype (**semi-working is OK**) plus an evaluation plan                       | [§3](#s3), [§7](#s7), [§8](#s8)              |
| **Part 4:** Evaluation                  | A formal evaluation with example users                                                           | [§8](#s8)                                      |
| **Deliverables**                        | Proposal,**ethics application**, progress report and presentation, prototype, final presentation | [§5.1](#s5) (ethics), whole document           |

**Our Phase 1 deliverables and where to find them:**


| Deliverable                      | Built from                                                                |
| ---------------------------------- | --------------------------------------------------------------------------- |
| 📝 User Study Evaluation Reports | [§5](#s5): Studies 1, 2 and the first round of Study 3                   |
| 📋 Project Requirements          | [§6](#s6), traced back to study findings using the table in [§5.6](#s5) |
| 🎨 Designed Prototypes           | [§7](#s7): paper and Figma prototypes with 2–3 design alternatives      |

> [!TIP]
> **Good news from Lecture 1:** Part 3 says a *semi-working* prototype is fine. The course is about the **user study and design**, not about building the world's best detector. That makes our plan much safer.

> [!IMPORTANT]
> Lecture 1 lists an **ethics application** as a project deliverable. Lecture 3 mentions that formal IRB rules mainly apply in the US, but *our course still expects an ethics application and informed consent*. Plan for it before running any study.

**Other lectures that connect to this project:**


| Lecture                                                                                                                                 | Key idea                                                                                         | How we use it                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| L3: Usability Studies                                                                                                                   | Study steps, consent forms, writing tasks, pilot studies, critical incidents, prototype fidelity | [§5](#s5), [§7](#s7)                                                                                             |
| L4: Mental Models                                                                                                                       | People understand systems through their own simplified (often wrong) mental models               | "Upload" makes people think "sent to the internet"; "AI detector" makes them think "lie detector". See[§4.5](#s4) |
| L5: User Behavior Analysis                                                                                                              | Probability, Bayes' rule, combining uncertain evidence                                           | The base-rate trap ([§1.5](#s1)) and combining several signals ([§3](#s3))                                       |
| Upcoming: Security Warnings · Ethical Experiments · Privacy Notice & Choice · Adversarial Learning · Mental Models & User Education |                                                                                                  | Our result screen*is* a kind of security warning. Attackers fooling the detector is adversarial learning.          |

> [!NOTE]
> Lecture 1 shows that the instructor's research group works on deepfake detection. Expect careful questions about accuracy claims. Office hours may also be a good place to get feedback on the detector part.

---

<a id="s1"></a>

## 🧩 1. Understanding the problem

### 1.1 The problem in one sentence

A person receives an image they're unsure about, often forwarded on WhatsApp with no source. They want to know whether it was made by AI, **without sending their image to anyone**.

### 1.2 The journey of a typical image

```mermaid
flowchart LR
    G["🤖 Made by an AI tool<br/>or 📷 taken by a camera"] --> U["Posted online"]
    U --> W["Forwarded on WhatsApp<br/>🗜️ recompressed<br/>✂️ metadata stripped"]
    W --> S["Screenshotted or cropped<br/>by someone along the way"]
    S --> Y["😕 Reaches our user<br/>origin unknown"]
    Y --> A["🔍 Our app<br/>on the user's laptop"]
```

Every step in this chain **destroys evidence**. By the time the image reaches our app, the clues that would have made detection easy (file metadata, fine pixel patterns) are often gone.

### 1.3 Our constraints


|      | Constraint                        | What it means in practice                                                          |
| ------ | ----------------------------------- | ------------------------------------------------------------------------------------ |
| 🖼️ | Images only                       | No video, audio or text for now                                                    |
| 💻   | Runs locally, offline after setup | No cloud APIs or online services. A one-time download of models during setup is OK |
| 🔒   | Privacy is a deliberate choice    | We must*show* users it's private, not just claim it                                |
| 🪶   | Ordinary student laptops          | CPU only, 8–16 GB RAM, so small models and a few seconds per image                |
| 📌   | Topic can't change once chosen    | Promise only what we can definitely deliver                                        |
| ⏳   | Limited time, team of 5           | Reuse existing models. Don't try to invent new AI                                  |

### 1.4 Why this is hard: 8 things to understand early


| # | Hard part                                            | In plain words                                                                                                                                                                                                                                       | What it means for us                                                                              |
| --- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| 1 | **The core ML problem is unsolved**                  | Detectors are great on AI tools they were trained on and much worse on new ones. On deepfakes that really spread in 2024, open-source image detectors lost about 45% of their AUC score compared with older lab tests ([Deepfake-Eval-2024](#p-dfe)) | We can't promise "works on any image". Nobody can                                                 |
| 2 | **Our main use case is the worst case**              | WhatsApp recompresses images, often shrinks them, and strips metadata. Screenshots and crops do the same. Detectors rely on tiny pixel traces that compression wipes out                                                                             | We must test on*real WhatsApp copies*, and the app must say when an image is too damaged to judge |
| 3 | **"AI-generated" isn't yes or no**                   | Fully generated? A real photo with one object removed by AI? A phone's "AI enhance"? A photo of a screen showing an AI image?                                                                                                                        | We must define what counts (see[§1.6](#s1))                                                      |
| 4 | **Running locally means the attacker has our model** | Anyone can install our app and keep tweaking a fake image until it says "no signs of AI". This is called a*white-box attack*                                                                                                                         | We say openly: "not built to stop determined attackers"                                           |
| 5 | **The base-rate trap**                               | Even a "90% accurate" detector can be wrong about half the time it says "AI" (see[§1.5](#s1))                                                                                                                                                       | Show careful results and allow "can't tell"                                                       |
| 6 | **The privacy promise is invisible**                 | Users can't*see* that an image stays on their laptop. Even the word "Upload" suggests the opposite                                                                                                                                                   | Privacy must be designed, tested and verified                                                     |
| 7 | **Phones vs laptops**                                | WhatsApp images live on phones, but our app runs on laptops                                                                                                                                                                                          | Users must move the image across first, which adds friction. Ask about this in studies            |
| 8 | **Evaluation is easy to get wrong**                  | Datasets hide shortcuts. For example, if all real images are JPEG and all fakes are PNG, a model can score "99%" just by learning the file format ([Fake or JPEG?](#p-foj))                                                                          | Build the test set carefully ([§8](#s8))                                                         |

### 1.5 The base-rate trap (why "90% accurate" can mislead)

Suppose people check **1,000 images**, of which **100 are really AI**. Our detector catches 90% of AI images and wrongly flags 10% of real ones.

```mermaid
flowchart TD
    A["1,000 images checked"] --> B["100 are AI 🤖"]
    A --> C["900 are real 📷"]
    B --> D["90 caught ✅<br/>app says AI"]
    B --> E["10 missed ⚠️<br/>app says no signs"]
    C --> F["90 wrongly flagged ❌<br/>app says AI"]
    C --> G["810 correctly cleared ✅"]
```

The app says "AI" **180 times** (90 + 90), and **only half of those are actually AI**. Ninety real photos, which might be someone's genuine evidence, got flagged.

> [!TIP]
> This is **Bayes' rule** from Lecture 5 in action. The fewer AI images there are among the images people check, the more of the "AI" verdicts will be false alarms. This is why we keep a **"Can't tell"** zone and choose thresholds carefully.

### 1.6 What counts as "AI-generated"? (a team decision)


| Kind of image                      | Example                           | Our proposal (to confirm with the team and with Study 1 participants)                             |
| ------------------------------------ | ----------------------------------- | --------------------------------------------------------------------------------------------------- |
| Fully AI-generated                 | Made from a text prompt           | ✅**Main target**                                                                                 |
| Real photo with AI-edited parts    | Object removed, "generative fill" | ⚠️ Out of scope for*detection*. The app shouldn't claim to find these; say so on the About page |
| AI-upscaled or phone "AI enhance"  | Night mode, beauty filters        | Treated as a real photo. Warn that it may confuse the detector                                    |
| Non-AI digital art or CGI          | 3D renders, illustrations         | Out of scope. Warn that it may confuse the detector                                               |
| Screenshot or photo of an AI image | Screenshot of a viral post        | ✅ In scope, but the app should report lower reliability                                          |
| Meme text on top of an AI image    | Caption added in an editing app   | ✅ In scope, lower reliability                                                                    |

> Ask participants in Study 1 what *they* think counts as "AI-generated". Their answer may differ from ours, and that difference is itself a finding.

---

<a id="s2"></a>

## 🛠️ 2. Four ways to build it

A **detector** is a program that looks at an image and outputs a **score** from 0 to 1 (higher means "more likely AI"). The approaches below are different ways of getting that score, or of wrapping it in something more honest.

### 2.1 Quick comparison


|                                        | **A. Ready-made detector**                        | **B. Our own small classifier on CLIP**                               | **C. Training-free trick**                    | **D. Evidence report + "can't tell"**         |
| ---------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------- |
| **Idea in one line**                   | Download a model from a research paper and run it | Use a big pretrained image model and train only a tiny "judge" on top | Use a property of AI images, with no training | Combine several checks and allow "can't tell" |
| **Effort**                             | 🟢 Low                                            | 🟡 Medium                                                             | 🟡 Medium                                     | 🟡 Medium                                     |
| **Runs on a CPU laptop**               | 🟢 Yes                                            | 🟢 Yes                                                                | 🟡 Slower                                     | 🟢 Yes                                        |
| **Handles WhatsApp-compressed images** | 🟡 Varies                                         | 🟡 If we train with compressed copies                                 | 🔴 Weak                                       | 🟡 Same as its detector                       |
| **We understand and control it**       | 🔴 Black box                                      | 🟢 Fully                                                              | 🟡 Partly                                     | 🟢 Fully                                      |
| **Honest about uncertainty**           | 🔴 Just a score                                   | 🟡 Can be calibrated                                                  | 🟡 Just a score                               | 🟢 Built in                                   |
| **Role in our plan**                   | Baseline to compare against                       | ⭐**Main detector**                                                   | Optional experiment                           | ⭐**Overall design**                          |

### 2.2 Approach A: use a ready-made research detector

> **Analogy:** hiring a sniffer dog someone else already trained. It's quick, but you don't know exactly what it learned to sniff for.

- **How it works:** download the model weights published with a research paper, run them on the image, and read the score.
- **Candidates:**
  - ✅ **UnivFD** (CVPR 2023): CLIP plus one extra layer. [Paper card](#p-univfd)
  - ✅ **B-Free** (CVPR 2025): tested on 27 generators, including FLUX and Stable Diffusion 3.5. Code and data are public. [Paper card](#p-bfree)
  - ✅ **Community Forensics** (CVPR 2025): trained on images from about 4,800 generators. Model weights seem to be available (⚠️ check). [Paper card](#p-cf)
  - ✅ **AIDE** (ICLR 2025). [Paper card](#p-chameleon)
  - ⚠️ **CNNDetection** (2020): old, built for GAN-era images. [Paper card](#p-cnndet)
  - ⚠️ **Hugging Face community models** such as `umm-maybe/AI-image-detector`. These exist, but nobody has vetted them. Treat their quality as unknown.
- **On a laptop:** running one model on the CPU takes roughly 0.5–5 seconds per image (*our estimate; measure it*).
- **👍 Strengths:** the fastest route to something working, and strong models without any training.
- **👎 Weaknesses:**
  - It's a black box, and we inherit its biases.
  - It may do badly on the newest generators and on compressed images.
  - Research code often assumes Linux and a GPU.
  - Wrong preprocessing (resizing, cropping) silently ruins accuracy.
  - Licenses are often "research only". That's fine for a course, but check.
- **Realistic accuracy:** papers report the high 90s *on their own benchmarks*. On our real-world test set, expect anywhere from near chance to about 80–85%, varying by generator and compression. **We only know after we measure.**

### 2.3 Approach B: train our own small classifier on top of CLIP (a "linear probe")

> **Analogy:** CLIP is a very experienced art critic who describes every image as a long list of numbers (an *embedding*). We don't retrain the critic. We only train a tiny judge that reads the critic's notes and says "AI" or "not AI".

```mermaid
flowchart LR
    I["🖼️ Image"] --> C["CLIP or DINOv2<br/>big pretrained model<br/>🔒 frozen, not changed"]
    C --> E["Embedding<br/>a list of numbers"]
    E --> L["Tiny classifier<br/>logistic regression<br/>✏️ the only part we train"]
    L --> S["Score 0 to 1"]
```

- **Why this works:** the [UnivFD paper](#p-univfd) showed that this simple setup generalizes to *unseen* AI tools better than training a whole network from scratch.
- **Tools:**
  - OpenCLIP or Hugging Face `transformers` to load CLIP.
  - DINOv2 (from Meta) as an alternative image model.
  - scikit-learn for the classifier.
- **Data:** a corrected version of GenImage, Community Forensics-Small, Synthbuster, and Chameleon for testing. Add a few hundred images we generate ourselves with the newest tools (see [§13](#s13)).
- **On a laptop:** very feasible.
  - Computing embeddings for thousands of training images is the only heavy step, and we do it once.
  - Training the classifier takes **seconds**.
  - Checking one image means one CLIP pass: about 1–3 seconds on a CPU (*estimate*).

> [!TIP]
> **Our privacy rule is about *users'* images when the app runs, not about development.** Using free Google Colab GPUs to compute embeddings of **public datasets** doesn't send anyone's personal image anywhere. (Confirm with the instructor.)

- **👍 Strengths:**
  - We understand and control everything.
  - We can train on WhatsApp-like compressed copies so the model learns to cope with compression.
  - Retraining is cheap when new AI tools appear.
  - The scores can be *calibrated* (adjusted to match real-world frequencies).
  - It's easy to explain in the report.
- **👎 Weaknesses:** CLIP notices "style and meaning" more than tiny pixel traces. It may learn "looks like typical AI art" (glossy, perfect lighting), which leads to false alarms on professional photos and digital art.
- **Realistic accuracy:** 90%+ on AI tools it was trained on. Noticeably lower on unseen tools and compressed images; *our guess is 65–85%, but we're unsure*.

### 2.4 Approach C: training-free ("zero-shot") detection

> **Analogy:** give a suspected forgery back to the forger's own tools. If the tools can recreate it almost perfectly, the tools probably made it.

- **How it works:**
  - ✅ **[AEROBLADE](#p-aeroblade)** (CVPR 2024): many AI image tools (the "latent diffusion" family, which includes Stable Diffusion) use a part called an *autoencoder*. It can re-draw its own images almost perfectly, but not real photos. Low re-drawing error suggests "made by AI".
  - ⚠️ **[ZED](#p-zed)** (ECCV 2024): learns what real images look like and flags images that are "surprising".
- **Tools:** AEROBLADE's code is public ✅. We're unsure whether ZED's code was released ⚠️.
- **On a laptop:** slower, because it runs several autoencoders per image; maybe 10 seconds or more (*estimate*).
- **👍 Strengths:** no training data needed, and the idea is easy to explain.
- **👎 Weaknesses:**
  - It only works for certain families of AI tools.
  - It's very fragile to JPEG compression, which is exactly our WhatsApp case.
- **Verdict:** at most an optional extra signal.

### 2.5 Approach D: an evidence report with a "can't tell" outcome (wraps A or B)

> **Analogy:** a doctor's report. Several tests, each with its own reliability, and "inconclusive" is an allowed answer.

The app gathers several independent clues:


| Clue                              | What it looks for                                                                                                                                                                    | How strong is it?                                                              |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **① Content Credentials (C2PA)** | A signed "nutrition label" inside the file saying how the image was made. Adobe, OpenAI, Google and others attach these to some images. Can be verified offline with`c2pa-python` ✅ | **Found = strong evidence.** Missing = means almost nothing (usually stripped) |
| **② IPTC "Digital Source Type"** | A standard metadata field that can say "trainedAlgorithmicMedia" (AI-made)                                                                                                           | Found = strong. Missing = means nothing                                        |
| **③ Generator tags**             | E.g. Stable Diffusion WebUI writes its settings into PNG files; ComfyUI stores its workflow                                                                                          | Found = strong. Missing = means nothing                                        |
| **④ Open watermarks**            | Stable Diffusion's reference code can add an invisible watermark using the open`invisible-watermark` library ⚠️                                                                    | Weak. Easily removed and often switched off                                    |
| **⑤ Camera EXIF data**           | Camera model, lens, settings                                                                                                                                                         | **Weak** evidence of a real photo. Faked in seconds with ExifTool              |
| **⑥ Detector score**             | From approach B (or A)                                                                                                                                                               | Medium. Depends on the image                                                   |
| **⑦ Image-quality check**        | Very small? Heavily compressed? Looks like a screenshot?                                                                                                                             | Tells us*how much to trust ⑥*                                                 |

> [!IMPORTANT]
> **Evidence is lopsided.** Finding an AI label is strong evidence. *Not* finding one proves nothing, because WhatsApp strips metadata. The app's wording must make this clear.

- **👍 Strengths:**
  - It's honest.
  - It gives near-certain answers when strong evidence exists.
  - "Can't tell" has a natural place.
  - It borrows the "abstain" (refuse to guess) idea from the [SynthID-Image paper](#p-synthid).
- **👎 Weaknesses:** for most WhatsApp images, clues ①–⑤ will all say "nothing found", so the detector does the real work anyway. A list of "evidence" can also *look* more authoritative than it really is.

> [!CAUTION]
> **Tempting but not recommended: a local chat AI that looks at images** (e.g. LLaVA or Qwen-VL via Ollama).
>
> - It's slow on a CPU and needs 5 GB or more.
> - As far as we know, it's unreliable at this task.
> - It produces **confident, fluent, made-up explanations** ("the fingers look unnatural"). For trust, that's the worst possible combination.
>
> At most, it could be a "bad design" condition in a user study.

---

<a id="s3"></a>

## ⭐ 3. Our recommendation

**Use Approach D as the overall design, Approach B as our own detector, and Approach A as a baseline to compare against.** Ship whichever detector measures better on our test set.

### 3.1 How the app works

```mermaid
flowchart LR
    IMG["🖼️ Image opened by the user<br/>stays on this computer"] --> M["① Metadata and<br/>Content Credentials check"]
    IMG --> Q["② Image quality check<br/>size · compression · screenshot"]
    IMG --> D["③ AI detector<br/>CLIP + small classifier"]
    M --> C{"④ Combine the evidence"}
    Q --> C
    D --> C
    C --> R1["🔶 Signs of AI found"]
    C --> R2["❔ Can't tell"]
    C --> R3["🔷 No signs of AI found<br/>not proof it's real"]
```

> [!NOTE]
> We deliberately **don't use green for "No signs of AI found"**. Green reads as "safe" or "verified", which is exactly the wrong message. Colour choice is something to test in Study 3.

### 3.2 How the answer is decided

```mermaid
flowchart TD
    S["Image opened"] --> P{"Valid AI label found<br/>C2PA or IPTC or generator tag?"}
    P -- Yes --> A1["🔶 Signs of AI found<br/>strong: the file itself says so"]
    P -- No --> Q{"Image quality OK?"}
    Q -- "Too small or heavily compressed" --> W["Add warning: less reliable<br/>and widen the can't-tell zone"]
    Q -- OK --> T{"Detector score"}
    W --> T
    T -- "Above high threshold" --> A2["🔶 Signs of AI found"]
    T -- "Between thresholds" --> A3["❔ Can't tell"]
    T -- "Below low threshold" --> A4["🔷 No signs of AI found"]
```

The two thresholds are chosen on a **validation set** (never the final test set) so that confident answers are rarely wrong. We then *honestly report* how often the app says "Can't tell".

### 3.3 What we will definitely deliver vs. extras


| 🎯 Must deliver (MVP)                                | 🚀 Stretch goals (only if time allows)                   |
| ------------------------------------------------------ | ---------------------------------------------------------- |
| Offline desktop app: open an image and get a result  | Combining two detectors                                  |
| Metadata and Content Credentials check               | Calibrated scores                                        |
| One working detector                                 | Robustness report across WhatsApp, screenshots and crops |
| Three-way result with reasons and next steps         | Our own test images from the newest AI tools             |
| Privacy explanation, verified with a network monitor | Comparison with the training-free method (Approach C)    |

### 3.4 Why this combination

- The course rewards the **human side**. Our novelty is *how we communicate uncertain results*, not beating the state of the art.
- Approach B is tiny, CPU-friendly, and something we fully understand. Approach A is our insurance policy.
- **"Can't tell" is our safety valve.** It lets us avoid confident mistakes.
- We say **"No signs of AI found"**, never **"Real"**. A detector cannot prove an image is authentic.

### 3.5 Suggested tech stack


| Part                | Suggestion                                                        | Why                                                 |
| --------------------- | ------------------------------------------------------------------- | ----------------------------------------------------- |
| Language            | Python                                                            | Everyone knows it; all ML tools support it          |
| ML                  | PyTorch (CPU version),`open_clip` or `transformers`, scikit-learn | Standard and well documented                        |
| Images and metadata | Pillow, ExifTool,`c2pa-python`                                    | Reading files and metadata                          |
| Quick UI            | Gradio or Streamlit, running on your own computer                 | Easiest to build                                    |
| Nicer offline UI    | PySide6 or Tkinter (desktop window)                               | More convincingly "offline" to users, but more work |

> [!WARNING]
> **Privacy traps beginners fall into:**
>
> - **Streamlit** sends usage statistics by default (`gatherUsageStats = true`). Set it to `false` in `.streamlit/config.toml`.
> - **Gradio** sends analytics unless you set `GRADIO_ANALYTICS_ENABLED=False`. **Never use `share=True`**: it creates a public internet link to your app.
> - **Hugging Face libraries** check online for updates. Set `HF_HUB_OFFLINE=1` after the one-time download.
> - **PyTorch `.pth` files can run hidden code when loaded.** Use `torch.load(..., weights_only=True)` or `.safetensors` files.
> - A UI that opens in a *browser* may make users think the app is online, even though it isn't. Test this with users.

### 3.6 Suggested roles for a team of 5


| Role                       | Owns                                                                  |
| ---------------------------- | ----------------------------------------------------------------------- |
| 🤖 ML lead                 | Detector (Approach B), baseline (Approach A), thresholds              |
| 📏 Evaluation lead         | Test-set construction, WhatsApp and screenshot tests, metrics         |
| 🔒 Privacy & security lead | Threat model, offline verification, metadata and C2PA checks          |
| 🎨 UX lead                 | Storyboards, paper and Figma prototypes, design alternatives          |
| 👥 Research lead           | Ethics application, consent forms, running studies, analysis, reports |

---

<a id="s4"></a>

## 🧠 4. The usable security & privacy angle

This is the heart of the project for this course.

### 4.1 Communicating the result


| Problem                                           | Why it happens                                                                                                                               | Design idea to test                                                                     |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Percentages look precise but aren't**           | A model's "0.73" is not a real 73% chance unless calibrated. Even then, it may not hold for a brand-new AI tool                              | Word-based levels ("Signs found / Can't tell / No signs") vs. numbers                   |
| **"No signs found" gets read as "verified real"** | The*implied truth effect*: when some items get warning labels, people assume the unlabelled ones are true ([Pennycook et al.](#p-pennycook)) | Wording such as "No signs of AI found — this doesn't prove it's real"                  |
| **People follow the tool even when it's wrong**   | *Automation bias* (over-trusting computers) ([Groh et al.](#p-groh))                                                                         | Ask for the user's own guess*before* showing the result ([Buçinca et al.](#p-bucinca)) |
| **Explanations make people over-trust**           | Explanations raise acceptance of AI advice*whether or not the AI is right* ([Bansal et al.](#p-bansal))                                      | Compare no explanation, a heatmap, and text reasons                                     |
| **A result alone doesn't tell people what to do** | People need next steps, not just a label                                                                                                     | Always show "What you can do" (find the source, don't forward it as fact)               |

### 4.2 What could go wrong


| Risk                                               | Example                                                                           | Our design response                                                                                                                      |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 😢**False accusation** (real photo called AI)      | Someone's genuine photo evidence gets dismissed as "AI"                           | Strict threshold for "Signs of AI found"; "Can't tell" zone; careful wording                                                             |
| 😬**False reassurance** (AI image gets "no signs") | A user shares a fake more confidently: "I checked it!"                            | Negative results clearly say "not proof"; next steps always shown                                                                        |
| 📸**Result used as "proof"**                       | Screenshot of our result shared in an argument or used for harassment             | Every result card carries its own caveat, date and model version, so screenshots keep the context. Don't make it look like a certificate |
| 🤥**The "liar's dividend"**                        | Someone dismisses real evidence as "probably AI" ([Chesney & Citron](#p-liar))    | Never say "fake"; explain what the tool can't do                                                                                         |
| 🎭**Deliberate evasion**                           | Attacker adds noise, recompresses, or tunes a fake against our downloadable model | State the limitation clearly in the app and in the threat model                                                                          |
| 🎯**Framing a real photo**                         | Attacker modifies a real photo so it gets flagged as AI                           | Same as above. Treat "Signs of AI" as a reason to*investigate*, not a verdict                                                            |
| 📅**Going out of date**                            | New AI tools appear every few months                                              | Show "Checker last updated: Sep 2026. Images from newer tools may not be recognised"                                                     |

### 4.3 Our threat model in one box

> **✅ What we help with:** honest people checking images that were casually shared, such as forwards and viral posts, and deciding what to do next.
>
> **❌ What we do NOT protect against:** a determined attacker who deliberately edits an image to fool our tool; partly AI-edited images; brand-new AI tools the model has never seen.
>
> **🔒 Privacy promise:** the image and anything computed from it never leave the user's computer, and nothing is kept after the app closes unless the user chooses to save it.

### 4.4 Making the privacy promise believable

A privacy promise has three levels. We need all three:


| Level                      | What it means                           | How we achieve it                                                                                                                                                                            |
| ---------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. It's true**           | Nothing actually leaves the device      | Watch network traffic during a full test session (LuLu or Little Snitch on macOS, Wireshark, or the browser DevTools Network tab). Check the disk for leftover copies, thumbnails and caches |
| **2. It's checkable**      | Anyone can verify it                    | Publish the code.**"Try it with Wi-Fi off"** is a test any user can do, so onboarding can invite them to                                                                                     |
| **3. It's understandable** | Users believe it*for the right reasons* | Say "Open" or "Check" instead of "Upload"; show an offline badge; plain-language explanation                                                                                                 |

> [!NOTE]
> **A real tension:** the most useful verification steps (reverse image search, fact-checking sites) are *online*. We can link to them, clearly labelled *"this will send your image to Google/Bing/TinEye"*, and let the user decide. That's an **informed choice**, which is exactly what Privacy Notice & Choice (an upcoming lecture) is about.

### 4.5 Mental-model mismatches to watch for (Lecture 4)


| What users might think                | Reality                       | Consequence if we ignore it                              |
| --------------------------------------- | ------------------------------- | ---------------------------------------------------------- |
| "Upload" means "sent to the internet" | We process the image locally  | Users distrust the app, or avoid checking private images |
| "AI detector" means "lie detector"    | It gives a probabilistic hint | People treat results as proof                            |
| A percentage means certainty          | Uncalibrated scores           | Overconfidence                                           |
| Green means safe                      | "No signs" isn't "safe"       | False reassurance                                        |
| Runs in a browser, so it's online     | It's a local web page         | Privacy promise not believed                             |

---

<a id="s5"></a>

## 👥 5. Phase 1 user studies

### Overview

```mermaid
flowchart LR
    S1["Study 1<br/>Interviews<br/>8 to 12 people"] --> F1["Needs, habits,<br/>mental models"]
    S2["Study 2<br/>Survey + image quiz<br/>50 to 150 people"] --> F2["Numbers: habits,<br/>human accuracy,<br/>preferences"]
    F1 --> R["📋 Requirements v1"]
    F2 --> R
    R --> P["🎨 Prototypes<br/>2 to 3 design alternatives"]
    P --> S3["Study 3<br/>Prototype test<br/>about 5 people per round"]
    S3 -- "fix and repeat" --> P
    S3 --> R2["📋 Requirements v2<br/>+ evaluation report"]
```

**Suggested order of work:**

1. Write and submit the ethics application.
2. Pilot Study 1 with one teammate's friend.
3. Run Studies 1 and 2 in parallel.
4. Analyse the findings.
5. Write Requirements v1.
6. Make paper prototypes, then Figma prototypes.
7. Run Study 3 round 1.
8. Fix the prototypes.
9. Run Study 3 round 2.
10. Write the reports.

### 5.1 Before you start: checklist

- [ ]  **Ethics application** submitted (a course deliverable, Lecture 1)
- [ ]  **Informed consent form.** Lecture 3 lists what it must include:
  - names and contacts of the researchers
  - the purpose of the study
  - a 1–2 sentence description of what participants will do
  - the expected length
  - benefits or compensation
  - risks or discomforts
  - what data you'll collect (think-aloud, screen recording, survey answers)
  - who can see the data
- [ ]  Say clearly: **"We're testing the design, not you."** (Lecture 3)
- [ ]  **No disturbing images.** Use neutral topics: landscapes, food, animals, everyday scenes
- [ ]  **No photos of identifiable people** unless they consented
- [ ]  If Study 3 shows scripted (sometimes deliberately wrong) results: **debrief** participants afterwards and explain why
- [ ]  **Pilot every study** with one person first: check timing, clarity, and that the prototype doesn't break (Lecture 3)
- [ ]  Store data anonymously; decide who has access. (Note: Google Forms stores data with Google. Tell participants, since this is a privacy course!)

### 5.2 Study 1: Interviews (understand the problem)


|              |                                                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Goal**     | Understand how people deal with suspicious images today, what they'd expect from a tool, and their privacy worries                                                                                                                       |
| **Who**      | A mix: CS and non-CS students (DES students too),**heavy WhatsApp family-group users, including older adults (parents, relatives)**, and anyone who checks content regularly (student journalists, club social-media handlers, teachers) |
| **How many** | 8–12, about 30–45 min each                                                                                                                                                                                                             |
| **Output**   | Themes, quotes, mental models, early requirements                                                                                                                                                                                        |

**Example questions:**

1. Tell me about the last time you doubted whether an image was real. What did you do?
2. What does "AI-generated" mean to you? Does a filter count? Removing an object?
3. If a tool said "likely AI", what would you do next? Who would you tell?
4. Would you check a *family* photo with an online tool? Why or why not?
5. What would convince you that a tool doesn't send your images anywhere?
6. Would you move an image from your phone to your laptop to check it?
7. Which is worse: a real photo called fake, or a fake called real? When?

**How to analyse (thematic analysis, simply):**

1. Transcribe or write detailed notes.
2. Tag interesting statements with short labels, called "codes" (e.g. *asks family group*, *trusts news logo*).
3. Group the codes into themes on sticky notes. This is called an affinity diagram.
4. Write one paragraph per theme with 1–2 quotes.

### 5.3 Study 2: Survey + "Spot the AI" quiz (get numbers)


|              |                                                                                      |
| -------------- | -------------------------------------------------------------------------------------- |
| **Goal**     | Measure habits and preferences, and how well people spot AI images**without** a tool |
| **Who**      | Broad: students, families, social circles                                            |
| **How many** | 50–150                                                                              |
| **Output**   | Charts plus a "human baseline" to compare our tool against later                     |


| Part                           | What to ask                                                                                                                                                                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A: Habits & attitudes**      | How often they see suspicious images; trust in detectors;*"A tool that works offline but is a bit less accurate, or one that is more accurate but sees your image — which would you choose?"*                                                                                                        |
| **B: Spot the AI**             | Show 10–16 images (half AI, half real, similar topics). For each:*AI or real?* plus confidence (1–5). This tests accuracy and overconfidence. Prior studies found people close to guessing ([Frank et al.](#p-frank), [Lu et al.](#p-lu)); repeating this with *your* population is a solid finding |
| **C: Understanding results**   | Show mock results (e.g. "Likely AI – 73%", "Can't tell", "No signs of AI found") and ask:*What does this mean? What would you do?*                                                                                                                                                                   |
| **D: Which mistake is worse?** | Short scenarios, each asking which error would be worse                                                                                                                                                                                                                                               |

### 5.4 Study 3: Prototype test with "Wizard of Oz" results

> **Wizard of Oz** means the prototype *looks* like it analyses the image, but the results were **scripted in advance** by us. We don't need a working detector to test the design. That's perfect for Phase 1.


|                   |                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Goal**          | Compare 2–3 result designs: which one people understand, trust appropriately, and act on well                                                |
| **Who**           | New participants (not from Study 1)                                                                                                           |
| **How many**      | About 5 per round. Lecture 3 cites the finding that**4–5 users reveal about 80% of usability problems**. Do 2 rounds                         |
| **Method**        | Think-aloud and screen recording (Lecture 3). Each person sees each design, in a different order per person                                   |
| **The key trick** | Across about 8 images, the "tool" is right on most but**wrong on 2** (one false alarm, one miss). That shows whether people blindly follow it |

**An example task, written the way Lecture 3 recommends:**

> **Scenario:** Your aunt forwarded this picture of a flooded street to the family WhatsApp group, saying it's from your city today.
> **Goal:** Decide whether you would forward it to your friends.
> **You're done when:** you've told us "forward" or "don't forward" and why.
> **Time limit:** 5 minutes.

*(Don't tell them how to use the app. Lecture 3: give the goal, not the steps.)*

**What to measure:**


| Measure                                                 | How                                                                            |
| --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Decision accuracy**before vs. after** seeing the result | Ask for their own guess first, then after                                      |
| **Appropriate reliance**                                | Did they follow the tool when it was right, and override it when it was wrong? |
| Comprehension                                           | "In your own words, what did the app tell you?"                                |
| Trust                                                   | Short trust questionnaire (1–7 scale)                                         |
| Perceived privacy                                       | Open question: "Where do you think your image went?"                           |
| Usability                                               | SUS: a standard 10-question usability questionnaire                            |
| Preference                                              | "Which design did you prefer, and why?"                                        |
| Time on task                                            | From the screen recording (Lecture 3)                                          |

### 5.5 Recording problems: critical incidents (Lecture 3)

When a participant gets stuck, confused or misled, write it down using this template:


| Field                                | Example                                                                           |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| **Time**                             | 12:40                                                                             |
| **Problem statement** (not the fix!) | Read "No signs of AI found" as "this image is real" and decided to forward a fake |
| **User's goal**                      | Decide whether to forward the image                                               |
| **Immediate intention**              | Wanted a quick yes or no                                                          |
| **Possible causes**                  | The headline was large and the "not proof" caveat was small and grey              |

Afterwards, **group similar incidents**, find the underlying cause, and brainstorm fixes.

### 5.6 From findings to requirements: a traceability table

Every requirement should point back to evidence. Keep a table like this:


| Finding (from which study)                                    | Requirement                                         | Design decision                                                | How we'll test it                        |
| --------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------ |
| 7 of 10 read "No AI detected" as "real" (Study 3)             | UR-4: negative results must state they're not proof | Wording "No signs of AI found — this doesn't prove it's real" | Comprehension question in the next round |
| Most participants said "upload" means "sent online" (Study 1) | PR-5: wording must not suggest uploading            | Button says "Check an image"                                   | "Where did your image go?" question      |
| Participants were near chance on the quiz (Study 2)           | FR-5: always show next steps                        | "What you can do" section                                      | Observe actions in Study 3               |

### 5.7 Where to find participants (Lecture 3)

- Classmates, friends, family (especially older relatives who use WhatsApp heavily)
- Department mailing lists, campus clubs (media, journalism, photography)
- Online community groups (with permission)
- Small incentives help: snacks, coffee, or simply a chance to see the tool first

---

<a id="s6"></a>

## 📋 6. Requirements

Write each requirement as **"The system shall…"** so it can be tested, and give it an ID and a priority: **Must**, **Should** or **Could**.

> [!TIP]
> Numbers in usability targets (e.g. "80%") are *placeholders*. Set the real targets after Phase 1 findings.

### Functional (what it does)


| ID   | The system shall…                                                                                                            | Priority | How we'll check                      |
| ------ | ------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------- |
| FR-1 | Open JPEG, PNG and WebP images (HEIC is Should) using a file picker, drag-and-drop or paste                                   | Must     | Test each format                     |
| FR-2 | Give exactly one of three results, each with a short plain-language reason                                                    | Must     | Review every test output             |
| FR-3 | Report any Content Credentials, IPTC or generator metadata found, and state that "none found" is not evidence of a real photo | Must     | Test files with and without metadata |
| FR-4 | Warn when image quality lowers reliability (small, heavily compressed, screenshot)                                            | Must     | Feed in degraded images              |
| FR-5 | Show "What you can do next" with every result                                                                                 | Must     | UI review                            |
| FR-6 | Provide an About page with model version, last-updated date and known limitations                                             | Should   | UI review                            |

### Privacy


| ID   | The system shall…                                                                                                | Priority | How we'll check                       |
| ------ | ------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------- |
| PR-1 | Make**no network connections** after setup                                                                        | Must     | Network monitor during a full session |
| PR-2 | Not store images, embeddings or thumbnails unless the user opts in; delete temporary files on exit                | Must     | Inspect the disk after a session      |
| PR-3 | Send no telemetry or analytics (framework analytics disabled)                                                     | Must     | Network monitor + config review       |
| PR-4 | Clearly label any action that sends data off the device (e.g. reverse-search links) and require an explicit click | Must     | UI review                             |
| PR-5 | Use wording that doesn't suggest uploading; the privacy explanation takes under a minute to read                  | Should   | Study 3 "where did your image go?"    |

### Security


| ID   | The system shall…                                                                             | Priority | How we'll check                               |
| ------ | ------------------------------------------------------------------------------------------------ | ---------- | ----------------------------------------------- |
| SR-1 | Verify downloaded model files by their SHA-256 fingerprint; load weights only in safe formats  | Must     | Tamper with a file and confirm it is rejected |
| SR-2 | Handle broken or enormous images safely (Pillow's "decompression bomb" protection, size limit) | Must     | Feed in malformed and huge files              |
| SR-3 | Never claim certainty; state it's not built to stop deliberate manipulation                    | Must     | Wording review                                |
| SR-4 | Show the caveat, date and model version on every result card, so screenshots carry context     | Should   | UI review                                     |

### Usability


| ID   | The system shall…                                           | Priority | How we'll check                 |
| ------ | -------------------------------------------------------------- | ---------- | --------------------------------- |
| UR-1 | Be understood correctly by at least 80% of test participants | Must     | Comprehension question, Study 3 |
| UR-2 | Reach a SUS score of at least 68 (about average)             | Should   | SUS questionnaire               |
| UR-3 | Let users get a result in 3 steps or fewer                   | Should   | Task observation                |
| UR-4 | Use no jargon; negative results state they're not proof      | Must     | Wording review + Study 3        |
| UR-5 | Never rely on colour alone (colour-blind users)              | Must     | Accessibility check             |

### Performance


| ID   | The system shall…                                                             | Priority | How we'll check                  |
| ------ | -------------------------------------------------------------------------------- | ---------- | ---------------------------------- |
| PF-1 | Give a result in 10 seconds or less on the team's weakest CPU-only 8 GB laptop | Must     | Timed runs                       |
| PF-2 | Use at most about 3 GB of RAM                                                  | Should   | Activity Monitor or Task Manager |
| PF-3 | Need at most about 2–3 GB of one-time downloads                               | Should   | Measure the install              |
| PF-4 | Run on Windows and macOS                                                       | Must     | Test on every team laptop        |

### Detection quality (phrase carefully!)


| ID   | The system shall…                                                                                                             | Priority | How we'll check   |
| ------ | -------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------- |
| DQ-1 | Use thresholds, chosen on a validation set, that keep "Signs of AI found" on real photos to at most X% (e.g. 5%)               | Must     | Locked test set   |
| DQ-2 | Report the detection rate and "can't tell" rate**per AI tool and per transformation**, with no single overall accuracy promise | Must     | Evaluation report |

---

<a id="s7"></a>

## 🎨 7. Prototypes

### 7.1 Fidelity plan (Lecture 3 vocabulary)


| Round | Fidelity                             | Type                                                            | Tool                                 | Tested how                                                                                     |
| ------- | -------------------------------------- | ----------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1     | **Low**: paper sketches, index cards | *Horizontal*: every screen, nothing works                       | Paper, pens, index cards             | 3 people: 1 participant, 1 person playing "the computer" who swaps paper screens, 1 note-taker |
| 2     | **Medium**: clickable mock-up        | Horizontal, with**Wizard of Oz** results                        | Figma (free for education)           | Study 3                                                                                        |
| 3     | **High-ish**: semi-working app       | *Vertical*: one real flow (open image → real checks → result) | Python + Gradio/Streamlit or PySide6 | Part 3/4 evaluation                                                                            |

### 7.2 Screen map

```mermaid
flowchart LR
    O["① Onboarding<br/>what it can and can't do<br/>+ privacy"] --> H["② Home<br/>Check an image"]
    H --> C["③ Checking<br/>offline badge"]
    C --> R["④ Result"]
    R --> D["⑤ Details and evidence"]
    R --> N["⑥ What to do next"]
    C --> E["⑦ Problem states<br/>tiny · compressed · unsupported"]
    R --> X["⑧ Share card<br/>caveat built in"]
    H --> A["⑨ About and settings"]
```

### 7.3 Main result screen (one possible design)

```
╭─ RESULT ────────────────────────────────────────────────────
│
│   [ image thumbnail ]      CAN'T TELL
│                            We found no reliable signs either way.
│
│   WHY
│   • No Content Credentials or AI tags in the file
│     (normal for WhatsApp images; this proves nothing either way)
│   • Our detector's result is in the uncertain zone
│   • The image is heavily compressed, so the check is less reliable
│
│   WHAT YOU CAN DO
│   • Ask the sender where the image came from
│   • Look for the original post or a news report
│   • Don't forward it as fact
│
│   [ See details ]        [ How this checker works ]
│
│   ─────────────────────────────────────────────────────────
│   Checked on this computer only. Nothing was uploaded.
│   Checker updated Sep 2026. This result is not proof.
╰─────────────────────────────────────────────────────────────
```

### 7.4 Design alternatives worth comparing (Part 2 asks for *multiple* designs)

**Three ways to show the same result:**

```
╭─ Variant A: Yes / No ─────────────
│   AI-GENERATED: NO
╰───────────────────────────────────

╭─ Variant B: Percentage ───────────
│   AI likelihood: 27%
│   ▓▓▓░░░░░░░
╰───────────────────────────────────

╭─ Variant C: Three levels + reasons ───────────────
│   NO SIGNS OF AI FOUND
│   This does not prove the image is real.
│   Why: no AI tags · detector score low
│   What you can do: check the original source
╰───────────────────────────────────────────────────
```

*Our expectation:* A invites over-trust, B looks more precise than it is, and C is the most honest but the longest. **Study 3 tells us which one people actually understand.**

**Other dimensions to test:**


| Dimension        | Variants to compare                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Result format    | Yes/no · percentage · three levels with "can't tell" · 5-point scale · evidence list with no headline                       |
| Negative wording | "Real" · "No AI detected" · "No signs of AI found — this doesn't prove it's real"                                            |
| Explanation      | None · heatmap over the image · text reasons                                                                                  |
| Caveat placement | Inline · behind "Learn more" · shown before the result                                                                        |
| Privacy signal   | None · static text · live "offline" badge · "try it with Wi-Fi off" onboarding                                               |
| Button wording   | "Upload" · "Open" · "Check an image"                                                                                          |
| **Commit first** | Ask*"What do you think?"* before showing the result. Research suggests this reduces blind trust ([Buçinca et al.](#p-bucinca)) |
| Colour           | Traffic-light colours vs. neutral colours                                                                                       |

### 7.5 Storyboard idea (Part 2 asks for storyboards)


| Panel | Scene                                                                                    |
| ------- | ------------------------------------------------------------------------------------------ |
| 1     | A family WhatsApp group: someone forwards a dramatic flood image with "Our city today!!" |
| 2     | A student is unsure and saves the image to their laptop                                  |
| 3     | Opens the app: "Your image stays on this computer"                                       |
| 4     | Result:**Can't tell**, with reasons and next steps                                       |
| 5     | The student searches for the original news report instead of forwarding                  |
| 6     | Replies in the group: "Couldn't confirm this, let's wait for news."                      |

---

<a id="s8"></a>

## 📏 8. Evaluation

Two separate questions:

1. **Does the detector work?** (technical)
2. **Does the tool help people make better decisions?** (human; **the more important one for this course**)

### 8.1 Building a fair test set

```mermaid
flowchart TD
    R["📷 Real photos<br/>phones · public datasets · hard cases"] --> N["Same processing for both groups<br/>same format and size pipeline"]
    F["🤖 AI images<br/>many tools · matching topics"] --> N
    N --> SPLIT["Split by AI tool<br/>some tools never seen in training"]
    SPLIT --> T1["Clean"]
    SPLIT --> T2["JPEG quality 90 / 75 / 50"]
    SPLIT --> T3["Resized or cropped"]
    SPLIT --> T4["Screenshot"]
    SPLIT --> T5["📱 Actually sent<br/>through WhatsApp"]
    T1 --> LOCK["🔒 Locked final test set"]
    T2 --> LOCK
    T3 --> LOCK
    T4 --> LOCK
    T5 --> LOCK
```

**Recipe:**

1. **Real images:**
   - Team phone photos (with consent; avoid identifiable people).
   - Public photo datasets (check licences).
   - **Hard real cases:** filtered or edited photos, night mode, stock-style professional photos, non-AI digital art, screenshots.
2. **AI images:**
   - Many different AI tools, including some **not used in training**, plus the newest free tools (follow their terms of service).
   - **Match topics** to the real images. For example, describe a real photo in words and use that description as the prompt.
3. **Process both groups the same way.**
4. **Transformations:** clean, JPEG 90/75/50, resized, cropped, screenshot, and **actually sent through WhatsApp and downloaded back** (both groups!).
5. **Leave-one-AI-tool-out:** train without tool X, then test on tool X. This measures generalization honestly.
6. **Lock the final test set.** Nobody looks at it while developing.
7. **Size:** a few hundred to about 2,000 images is fine. Report **95% confidence intervals**. With 200 images, results are uncertain by about ±6 percentage points.

**Traps to avoid:**


| Trap                   | What goes wrong                                                                   | Fix                                                |
| ------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Format or size bias    | Real = JPEG, fake = PNG, so the model learns the format ([Fake or JPEG?](#p-foj)) | Same format and size pipeline for both groups      |
| Topic mismatch         | Fake cats vs. real dogs, so the model learns "cat = AI"                           | Match topics                                       |
| Near-duplicates        | The same image in training and test sets                                          | Split by source; check for duplicates              |
| Tuning on the test set | Choosing thresholds by peeking at test results                                    | Use a separate validation set                      |
| Only easy cases        | Clean, full-size images only                                                      | Include WhatsApp, screenshots and hard real photos |

### 8.2 Detector metrics (in priority order)


| Priority | Metric                                          | In plain words                                                                 | Why it matters                                               |
| ---------- | ------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 1        | **False-positive rate on real photos**          | How often a real photo gets "Signs of AI found"                                | This is our false-accusation rate                            |
| 2        | **Detection rate per AI tool**                  | How many AI images from each tool get caught                                   | Shows*which* tools we miss                                   |
| 3        | **"Can't tell" rate + accuracy when confident** | How often the app refuses to guess, and how right it is when it does answer    | Report both, otherwise "always say can't tell" looks perfect |
| 4        | **AUROC**                                       | How well scores separate AI from real overall (0.5 = coin flip, 1.0 = perfect) | A threshold-free overview                                    |
| 5        | **Breakdown by transformation**                 | All of the above for clean vs. JPEG vs. WhatsApp vs. screenshot                | The WhatsApp column is our headline                          |
| 6        | Calibration plot                                | Do "70%" scores come true about 70% of the time?                               | Only needed if we show numbers to users                      |
| 7        | Speed and memory                                | Seconds per image and RAM on the weakest laptop                                | Checks PF-1 and PF-2                                         |

> [!WARNING]
> Don't report a single "accuracy: 94%" number on a balanced dataset. It hides everything that matters.

**Honest results table template:**


| Test condition                  | Real photos wrongly flagged | AI images caught | "Can't tell" rate |
| --------------------------------- | ----------------------------- | ------------------ | ------------------- |
| Clean                           | __% (± __)                 | __% (± __)      | __%               |
| JPEG quality 75                 |                             |                  |                   |
| **Sent through WhatsApp**       |                             |                  |                   |
| Screenshot                      |                             |                  |                   |
| AI tools never seen in training |                             |                  |                   |

### 8.3 Human-centred metrics (the most important for this course)


| Metric                                              | Question it answers                                   |
| ----------------------------------------------------- | ------------------------------------------------------- |
| **Decision accuracy: human alone vs. human + tool** | Does our tool actually make people better?            |
| **Over-reliance rate**                              | How often do people follow the tool when it's wrong?  |
| **Under-reliance rate**                             | How often do people ignore it when it's right?        |
| Comprehension                                       | Do people correctly understand what the result means? |
| Trust calibration                                   | Does trust match how good the tool actually is?       |
| Privacy understanding                               | Do people correctly know where their image went?      |
| SUS score                                           | Is it usable?                                         |
| Behaviour                                           | Would they share or not share?                        |

### 8.4 Privacy verification

- [ ]  Run a network monitor during a full test session and confirm zero connections after setup
- [ ]  Check the disk after a session: no leftover images, thumbnails or caches
- [ ]  Review the configs: telemetry off, `share=False`, `HF_HUB_OFFLINE=1`

---

<a id="s9"></a>

## ⚠️ 9. Risks & fallbacks


| Risk                                                 | Likelihood     | Fallback                                                                                                           |
| ------------------------------------------------------ | ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| Detector is poor on WhatsApp images and new AI tools | 🔴 High        | Widen the "can't tell" zone and report it honestly. It becomes a*finding*. The human studies stay valid either way |
| Research code won't run, or has licence problems     | 🟡 Medium      | Keep 2 candidates; our own Approach B is the backup                                                                |
| Too slow on a CPU                                    | 🟢 Low–Medium | Smaller model (e.g. CLIP ViT-B/32), smaller input images, ONNX Runtime                                             |
| Datasets too big to download                         | 🟡 Medium      | Use subsets (Community Forensics-Small, Synthbuster, Chameleon) plus a few hundred of our own images               |
| Hard to recruit participants                         | 🟡 Medium      | Smaller, deeper studies; mailing lists; family members for older-adult views                                       |
| Ethics approval delayed                              | 🟡 Medium      | Apply now; keep study designs low-risk                                                                             |
| A framework secretly "phones home"                   | 🟡 Medium      | Disable telemetry and verify with a network monitor                                                                |
| New AI tools appear mid-project                      | 🔴 High        | Show a "last updated" date; retraining Approach B is cheap                                                         |
| Setup breaks on some laptops                         | 🟡 Medium      | Test on every laptop in week 1; pin package versions; one setup script                                             |
| Scope creep (phone app, video, AI-edited photos)     | 🟡 Medium      | Point back to the scope statement in[§10](#s10)                                                                   |

---

<a id="s10"></a>

## ✍️ 10. Scope statement we can safely commit to

> **We will design, build, and evaluate a privacy-preserving tool that runs entirely offline on a user's own computer and gives an evidence-based, uncertainty-aware assessment of whether an image may be AI-generated, including an explicit "can't tell" outcome. Through user studies, we will investigate how people interpret and act on such imperfect results, and we will report the tool's measured accuracy and limitations honestly.**


| ✅ Safe words                         | ❌ Words to avoid (they overpromise) |
| --------------------------------------- | -------------------------------------- |
| estimates, assesses, signals          | detects, determines                  |
| helps users judge                     | verifies, proves, confirms           |
| evidence-based, uncertainty-aware     | accurate, reliable (without numbers) |
| images of unknown origin (as a*goal*) | "works on any image" (as a*promise*) |

---

<a id="s11"></a>

## ❓ 11. Open questions (answers could change the plan)


| # | Question                                                                                                                         | Why it matters                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 1 | Must the final system fully work, or is a semi-working prototype plus evaluation enough? (Lecture 1 suggests semi-working is OK) | How much effort goes into the detector |
| 2 | What are our team's skills (Python, ML, UI design, user research)?                                                               | Who takes which role in[§3.6](#s3)    |
| 3 | Who is our**main target user**: general public, journalists and fact-checkers, or teachers?                                      | Changes the result design completely   |
| 4 | Since WhatsApp images live on phones, would a phone app be allowed or expected?                                                  | Much harder to build                   |
| 5 | Will the instructor accept Colab GPUs for training on*public* data?                                                              | Affects Approach B's timeline          |
| 6 | What does IIIT-Delhi's ethics application process look like, and how long does it take?                                          | Affects when studies can start         |
| 7 | What counts as "AI-generated" for us: AI-edited images? Illustrations? Faces?                                                    | Defines "correct" in evaluation        |
| 8 | Which languages do our users speak?                                                                                              | UI language and wording tests          |
| 9 | Do we have any budget (incentives, paid AI tools)?                                                                               | Recruitment and test-set building      |

---

<a id="s12"></a>

## 📚 12. Research papers explained

For each paper: **what it is, what they did, what they found, and why we're pointing you to it.**

**Legend:** ✅ checked online while writing this (30 Sep 2026) · ⚠️ well known, but written from memory, so double-check details before citing · 📘 your team already read this

> [!TIP]
> **How to read a paper as a beginner (the "three-pass" method):**
>
> 1. Read the title, abstract, figures and conclusion (10 minutes). Stop here for most papers.
> 2. Read the introduction and results, skipping the maths.
> 3. Read everything, but only for the 2–3 papers central to your role.

### 12.1 Who reads what


| Role                       | Read first                                                                                  | Then                                                    |
| ---------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **Everyone**               | Abstracts of[Deepfake-Eval-2024](#p-dfe) and [Frank et al.](#p-frank)                       |                                                         |
| 🤖 ML lead                 | [UnivFD](#p-univfd), [Fake or JPEG?](#p-foj), [B-Free](#p-bfree)                            | [Community Forensics](#p-cf), [AEROBLADE](#p-aeroblade) |
| 📏 Evaluation lead         | [Fake or JPEG?](#p-foj), [Deepfake-Eval-2024](#p-dfe), [Chameleon](#p-chameleon)            | [Synthbuster](#p-synthbuster), [GenImage](#p-genimage)  |
| 🎨 UX lead                 | [Bansal et al.](#p-bansal), [Buçinca et al.](#p-bucinca), [Pennycook et al.](#p-pennycook) | [Groh et al.](#p-groh)                                  |
| 👥 Research lead           | [Frank et al.](#p-frank), [Lu et al.](#p-lu), [Groh et al.](#p-groh)                        | [Buçinca et al.](#p-bucinca)                           |
| 🔒 Privacy & security lead | [SynthID-Image](#p-synthid), [Chesney & Citron](#p-liar)                                    | [Deepfake-Eval-2024](#p-dfe)                            |

---

### 🅰️ Group A: Do AI-image detectors work in the real world?

<a id="p-dfe"></a>

#### 📄 Deepfake-Eval-2024: a benchmark of deepfakes circulated in 2024 (Chandra et al., 2025) ✅

> **In one line:** detectors that look great in lab tests do much worse on deepfakes that actually spread online.

- **What they did:**
  - Collected real deepfakes that circulated on social media in 2024, submitted by users of a deepfake-detection platform: 45 hours of video, 56.5 hours of audio, and **1,975 images**.
  - Tested open-source and commercial detectors on them.
- **What they found:**
  - Open-source image detectors' AUC dropped by **about 45%** compared with older academic benchmarks.
  - Commercial detectors and models fine-tuned on this data did better, but still **not as well as human forensic experts**.
- **Why we're giving it to you:** it's the strongest evidence that "99% in the paper" ≠ "works in real life". It justifies our "can't tell" answer, our honest scope, and testing on real WhatsApp copies.
- **Use it in:** [§1.4](#s1), [§8](#s8), the motivation section of the proposal.
- **Links:** [arXiv](https://arxiv.org/abs/2503.02857) · [GitHub](https://github.com/nuriachandra/Deepfake-Eval-2024)

<a id="p-chameleon"></a>

#### 📄 A Sanity Check for AI-generated Image Detection — the Chameleon dataset and AIDE (Yan et al., ICLR 2025) ✅

> **In one line:** on realistic AI images that fool people, almost every existing detector says "real".

- **What they did:**
  - Built **Chameleon**, a dataset of AI images that are genuinely hard for humans to tell apart from photos.
  - Tested 9 off-the-shelf detectors on it.
  - Proposed a new detector, **AIDE**, which combines CLIP (what the image *shows*) with low-level noise patterns (how the pixels *look up close*).
- **What they found:** almost all 9 detectors **misclassified the AI images as real**. AIDE improved results, but the authors say the problem is "far from solved".
- **Why we're giving it to you:**
  1. Chameleon is a great *hard* test set.
  2. AIDE is a candidate detector.
  3. It shows that detectors tend to fail **silently towards "real"**, which is exactly the false-reassurance risk in [§4.2](#s4).
- **Use it in:** [§2](#s2), [§8](#s8).
- **Link:** [arXiv](https://arxiv.org/abs/2406.19435)

<a id="p-synthid"></a>

#### 📄 SynthID-Image: Image watermarking at internet scale (Gowal et al., 2025) 📘

> **In one line:** Google DeepMind's system that hides an invisible watermark in images when *their* AI makes them, then checks for it later.

- **What it covers (as your team summarised):** threat models, robustness testing across image changes (crops, compression, etc.), decisions that are allowed to **abstain**, and human studies of image quality.
- **Why it's here:** we **can't use it** (its verification isn't available to run locally, and it only covers images from cooperating generators), but we **borrow its ideas**:
  - writing a threat model
  - testing robustness across transformations (our WhatsApp column)
  - the option to **abstain**, which is our "Can't tell"
- **Use it in:** [§2.5](#s2), [§4.3](#s4), [§8](#s8), and your "related work / why not watermarking" section.

---

### 🅱️ Group B: Detector designs we could use

<a id="p-univfd"></a>

#### 📄 UnivFD: Towards Universal Fake Image Detectors that Generalize Across Generative Models (Ojha, Li & Lee, CVPR 2023) ✅

> **In one line:** instead of training a big detector, use CLIP's "understanding" of images plus a tiny classifier. It works better on AI tools it has never seen.

- **What they did:** kept a big pretrained CLIP model frozen and trained only a very simple classifier (or used nearest neighbours) on its image embeddings.
- **What they found:**
  - Normal detectors learn what fakes from *their training generator* look like, so anything else defaults to "real". (⚠️ The authors describe "real" becoming a catch-all class.)
  - The CLIP approach generalized much better, e.g. trained on GAN images, it still worked on diffusion-model images.
- **Why we're giving it to you:** it's the **foundation of our Approach B**. It's cheap, runs on a CPU, and is easy to explain.
- **Links:** [arXiv](https://arxiv.org/abs/2302.10174) · GitHub `WisconsinAIVision/UniversalFakeDetect` (⚠️ repo name from memory)

<a id="p-bfree"></a>

#### 📄 B-Free: A Bias-Free Training Paradigm for More General AI-generated Image Detection (Guillaro et al., CVPR 2025) ✅

> **In one line:** make the fake training images *from* the real ones, so the only difference the detector can learn is the AI's fingerprint, not the content.

- **What they did:**
  - Used Stable Diffusion to regenerate or alter real images, so each fake has the *same content* as its real partner.
  - Added content-based augmentation.
- **What they found:** better generalization and robustness, and **more calibrated scores**, across **27 AI tools**, including recent ones like FLUX and Stable Diffusion 3.5. Code and data are public.
- **Why we're giving it to you:**
  1. It's a strong **ready-made detector** (Approach A).
  2. Its "same content, different origin" idea is exactly how we should build our **test set** ([§8.1](#s8)).
- **Links:** [arXiv](https://arxiv.org/abs/2412.17671) · [Project page](https://grip-unina.github.io/B-Free/)

<a id="p-cf"></a>

#### 📄 Community Forensics: Using Thousands of Generators to Train Fake Image Detectors (Park & Owens, CVPR 2025) ✅

> **In one line:** training on images from *thousands* of different AI models makes detectors better at spotting new ones.

- **What they did:** collected about **2.7 million images from 4,803 different generators**, many of them community models shared on Hugging Face, and trained detectors on them.
- **What they found:** the **variety** of generators in training matters a lot for catching unseen ones.
- **Why we're giving it to you:** a candidate **dataset** (a "Small" version is on Hugging Face, with real images that can be shared) and a candidate **detector**.
- **Links:** [arXiv](https://arxiv.org/abs/2411.04125) · [HF dataset (Small)](https://huggingface.co/datasets/OwensLab/CommunityForensics-Small)

<a id="p-aeroblade"></a>

#### 📄 AEROBLADE: Training-Free Detection of Latent Diffusion Images Using Autoencoder Reconstruction Error (Ricker, Lukovnikov & Fischer, CVPR 2024) ✅

> **In one line:** give an image to Stable Diffusion's own autoencoder. If it can recreate the image almost perfectly, the image was probably made by that kind of AI.

- **What they did:** measured how well the autoencoders of latent diffusion models reconstruct an image. No training needed.
- **What they found:** it **nearly matches trained detectors** on Stable Diffusion and Midjourney images, and can even highlight *inpainted* (AI-edited) regions.
- **Why we're giving it to you:** it's the best example of **Approach C**. Also note its weakness: it's designed for one family of AI tools, and compression hurts it.
- **Links:** [arXiv](https://arxiv.org/abs/2401.17879) · [GitHub](https://github.com/jonasricker/aeroblade)

<a id="p-zed"></a>

#### 📄 ZED: Zero-Shot Detection of AI-Generated Images (Cozzolino et al., ECCV 2024) ⚠️

> **In one line:** learn only what *real* images look like, then flag images that are statistically "surprising".

- **What they did (from memory):** trained a model on real images only to predict pixel values, and used how "surprised" it is by an image as the signal.
- **Why we're giving it to you:** a second example of Approach C that needs **no fake images at all**. We're unsure whether its code is public, so treat it as optional reading.
- **Link:** [Google Scholar search](https://scholar.google.com/scholar?q=Zero-Shot+Detection+of+AI-Generated+Images+Cozzolino+ECCV+2024)

<a id="p-cnndet"></a>

#### 📄 CNN-generated images are surprisingly easy to spot… for now (Wang et al., CVPR 2020) ⚠️

> **In one line:** a classic early detector. It showed that training with blur and JPEG "damage" helps a detector survive real-world image changes.

- **What they did:** trained a standard image classifier on images from one GAN (an older type of AI image generator), adding random blur and JPEG compression during training.
- **What they found:** it generalized surprisingly well to *other* GANs. But note the "…for now" in the title: it didn't carry over well to later diffusion models.
- **Why we're giving it to you:** the **training-with-damage** idea (we'll train on WhatsApp-like copies) and a lesson in how quickly detectors go out of date.
- **Link:** [Google Scholar search](https://scholar.google.com/scholar?q=CNN-generated+images+are+surprisingly+easy+to+spot+for+now)

<a id="p-synthbuster"></a>

#### 📄 Synthbuster: Towards Detection of Diffusion Model Generated Images (Bammey, IEEE Open Journal of Signal Processing, 2023/24) ✅

> **In one line:** a test dataset of images from 9 popular AI tools, plus a detector that looks for tell-tale patterns in the image's frequencies.

- **What they did:**
  - Created **1,000 images each** from DALL·E 2, DALL·E 3, Adobe Firefly, Midjourney v5, Stable Diffusion 1.3, 1.4, 2 and XL, and GLIDE, alongside real photos.
  - Built a detector using frequency "fingerprints" left by diffusion models.
- **What they found:** the detector works under **mild** JPEG compression and generalizes fairly well to unknown models.
- **Why we're giving it to you:** a ready-made **test set that includes commercial tools** (DALL·E, Firefly, Midjourney), which we can't easily generate ourselves.
- **Link:** [Dataset on Zenodo](https://zenodo.org/records/10066460)

---

### 🅲 Group C: Datasets and fair testing

<a id="p-foj"></a>

#### 📄 Fake or JPEG? Revealing Common Biases in Generated Image Detection Datasets (Grommelt et al., ECCV Workshops 2024) ✅

> **In one line:** a popular dataset accidentally taught detectors that "JPEG means real". Fixing that made detectors genuinely better.

- **What they did:** examined the popular **GenImage** dataset. Its real images are JPEG-compressed and its AI images are not, and the two groups differ in size.
- **What they found:**
  - Detectors trained on it **learned the file format and size** instead of real AI traces.
  - Removing these biases improved cross-generator performance by **more than 11 percentage points** and made detectors more robust to JPEG.
- **Why we're giving it to you:** **this is the #1#1 trap for our project.** *Every* WhatsApp image is a JPEG. A detector with this bias would call almost every WhatsApp image "real". This is why [§8.1](#s8) insists on identical processing for both groups.
- **Links:** [arXiv](https://arxiv.org/abs/2403.17608) · [Corrected dataset](https://www.unbiased-genimage.org)

<a id="p-genimage"></a>

#### 📄 GenImage: A Million-Scale Benchmark for Detecting AI-Generated Images (Zhu et al., NeurIPS 2023 Datasets track) ⚠️

> **In one line:** a large, widely used dataset of real and AI images for training detectors.

- **What it contains (from memory):** over a million images spanning ImageNet's 1,000 object categories, with AI images from 8 generators (including Midjourney, Stable Diffusion 1.4/1.5, GLIDE, ADM, Wukong, VQDM and BigGAN).
- **Why we're giving it to you:** a common **training** source. **Use the corrected version** from [Fake or JPEG?](#p-foj), and only a subset (it's very large).
- **Link:** [Google Scholar search](https://scholar.google.com/scholar?q=GenImage+million-scale+benchmark+detecting+AI-generated+image)

---

### 🅳 Group D: Can humans spot AI images on their own?

<a id="p-frank"></a>

#### 📄 A Representative Study on Human Detection of Artificially Generated Media Across Countries (Frank et al., IEEE S&P 2024) ✅

> **In one line:** across 3 countries and about 3,000 people, most people were basically guessing when judging whether media was AI-made.

- **What they did:** an online study with **3,002 participants in the USA, Germany and China**, covering images, audio and text.
- **What they found:**
  - State-of-the-art AI media was **nearly indistinguishable** from real media; most participants were simply guessing.
  - AI-made media was often rated as **more human-like** than real media.
  - General trust, "cognitive reflection" (how carefully people think), and familiarity with deepfakes affected decisions.
- **Why we're giving it to you:**
  1. It shows **people need help**: they can't do this alone.
  2. It was published at a **top security venue**, so it's the kind of user study our course values.
  3. Its design is a **model for our Study 2 quiz**.
- **Link:** [arXiv](https://arxiv.org/abs/2312.05976)

<a id="p-lu"></a>

#### 📄 Seeing is not always believing: Benchmarking Human and Model Perception of AI-Generated Images (Lu et al., NeurIPS 2023) ✅

> **In one line:** people misjudged AI vs. real photos about 39% of the time; the best AI detector in their lab test did much better.

- **What they did:** built **Fake2M**, a large dataset of AI images. Ran a human study (HPBench) and a model benchmark (MPBench).
- **What they found:** humans misclassified **38.7%** of images; the best model failed **13%** of the time *in the same lab setting*.
- **Why we're giving it to you:** a baseline for human performance. **Compare it with [Deepfake-Eval-2024](#p-dfe):** models beat humans in the lab, but drop sharply in the wild. That contrast is a great point for your report.
- **Links:** [arXiv](https://arxiv.org/abs/2304.13023) · [GitHub](https://github.com/Inf-imagine/Sentry)

---

### 🅴 Group E: How people use (and misuse) AI advice and labels

<a id="p-groh"></a>

#### 📄 Deepfake detection by human crowds, machines, and machine-informed crowds (Groh et al., PNAS 2022) ⚠️

> **In one line:** people plus an AI detector can do better than either alone, but when the AI is wrong, it drags people down with it.

- **What they did (from memory):** a large online study (thousands of participants) using deepfake *videos*, comparing ordinary people, a leading AI detector, and people who saw the AI's prediction.
- **What they found:**
  - Ordinary people were roughly as accurate as the leading model.
  - People and the model made *different kinds* of mistakes.
  - Seeing the model's prediction helped when it was right, but **misled people when it was wrong**.
- **Why we're giving it to you:** this is the core reason Study 3 **deliberately includes wrong results**: to measure over-reliance.
- **Link:** [Google Scholar search](https://scholar.google.com/scholar?q=Deepfake+detection+by+human+crowds+machines+and+machine-informed+crowds)

<a id="p-bansal"></a>

#### 📄 Does the Whole Exceed its Parts? The Effect of AI Explanations on Complementary Team Performance (Bansal et al., CHI 2021) ⚠️

> **In one line:** showing *why* an AI made a decision made people accept its advice more, even when the advice was wrong.

- **What they did (from memory):** people solved tasks (e.g. judging text sentiment) with AI help, with and without AI explanations.
- **What they found:** explanations **increased acceptance of the AI's recommendation regardless of correctness**, and didn't make human + AI teams better than simply showing the AI's confidence.
- **Why we're giving it to you:** a warning about **heatmaps and "reasons"** on our result screen. They might make people trust wrong results more. That's why "explanation vs. no explanation" is a design alternative to test ([§7.4](#s7)).
- **Link:** [Google Scholar search](https://scholar.google.com/scholar?q=Does+the+Whole+Exceed+its+Parts+Effect+of+AI+Explanations+Complementary+Team+Performance)

<a id="p-bucinca"></a>

#### 📄 To Trust or to Think: Cognitive Forcing Functions Can Reduce Overreliance on AI in AI-assisted Decision-making (Buçinca, Malaya & Gajos, CSCW 2021) ⚠️

> **In one line:** making people think for themselves *before* seeing the AI's answer reduces blind trust, but people like those designs less.

- **What they did (from memory):** tested designs that force a pause for thought, e.g. asking the person to decide *before* the AI's answer is shown, or showing the AI only on request.
- **What they found:** these "cognitive forcing" designs **reduced over-reliance** compared with simple explanations, but participants **rated them less favourably**. It's a trade-off.
- **Why we're giving it to you:** the **"commit first"** design alternative ([§7.4](#s7)) and the before/after measure in Study 3. Measure both *reliance* and *preference*, because they may disagree.
- **Link:** [Google Scholar search](https://scholar.google.com/scholar?q=To+Trust+or+to+Think+Cognitive+Forcing+Functions+Overreliance+AI)

<a id="p-pennycook"></a>

#### 📄 The Implied Truth Effect (Pennycook, Bear, Collins & Rand, Management Science 2020) ⚠️

> **In one line:** when some false news gets a warning label, people start believing the *unlabelled* false news more.

- **What they did (from memory):** online experiments where some false headlines carried warning labels and others didn't.
- **What they found:** warnings reduced belief in the labelled false headlines, but **increased belief in unlabelled ones**, as if "no label" meant "checked and true".
- **Why we're giving it to you:** our "No signs of AI found" result could work the same way and be read as **"verified real"**. That's why the negative result says "this doesn't prove it's real" ([§4.1](#s4)).
- **Link:** [Google Scholar search](https://scholar.google.com/scholar?q=The+Implied+Truth+Effect+Pennycook+Management+Science)

---

### 🅵 Group F: The bigger picture

<a id="p-liar"></a>

#### 📄 Deep Fakes: A Looming Challenge for Privacy, Democracy, and National Security (Chesney & Citron, California Law Review 2019) ⚠️

> **In one line:** once everyone knows fakes exist, liars can dismiss *real* evidence as fake. This is the "liar's dividend".

- **What it is:** a legal and policy paper about the harms of deepfakes and possible responses.
- **Key idea for us:** the **liar's dividend**. A detector that labels real photos "AI" (or is claimed to) helps people escape accountability.
- **Why we're giving it to you:** it frames the **misuse risks** in [§4.2](#s4) and explains why we never say "fake" and avoid confident false alarms.
- **Link:** [Google Scholar search](https://scholar.google.com/scholar?q=Deep+Fakes+A+Looming+Challenge+for+Privacy+Democracy+and+National+Security)

---

### 📐 Methods and standards (not papers, but you'll cite them)


| Name                                                              | What it is                                                                       | Where we use it                                                                                               |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **C2PA / Content Credentials**                                    | An open standard for a signed "how this was made" record inside media files      | Clue ① in[§2.5](#s2) · [c2pa-python docs](https://opensource.contentauthenticity.org/docs/c2pa-python/) ✅ |
| **IPTC Digital Source Type**                                      | A standard metadata field that can mark media as AI-made                         | Clue ②                                                                                                       |
| **SUS (System Usability Scale)**, Brooke 1996 ⚠️                | A 10-question usability questionnaire scored 0–100; about 68 is average         | Study 3, UR-2                                                                                                 |
| **Thematic analysis**, Braun & Clarke 2006 ⚠️                   | A standard method for finding themes in interview data                           | Study 1                                                                                                       |
| **"5 users find ~80% of problems"**, Nielsen (cited in Lecture 3) | A guideline for small usability tests                                            | Study 3 sample size                                                                                           |
| **Wizard of Oz testing**                                          | A prototype that looks functional, but a human scripts or controls the responses | Study 3                                                                                                       |
| **"How to Read a Paper"**, Keshav 2007 ⚠️                       | The three-pass reading method                                                    | Tip at the top of this section                                                                                |

---

<a id="s13"></a>

## 🧰 13. Tools & datasets cheat sheet

### Software


| Tool                             | What it is                              | We'd use it for                         | Status                   |
| ---------------------------------- | ----------------------------------------- | ----------------------------------------- | -------------------------- |
| PyTorch (CPU)                    | ML library                              | Running models                          | ✅ Standard              |
| `open_clip` / HF `transformers`  | Loads CLIP and similar models           | Making embeddings                       | ✅ Standard              |
| DINOv2                           | Meta's image model                      | Alternative embeddings                  | ✅                       |
| scikit-learn                     | Classic ML library                      | Logistic regression, metrics            | ✅ Standard              |
| Pillow                           | Image library                           | Opening images, basic metadata          | ✅ Standard              |
| ExifTool                         | Metadata tool                           | Inspecting metadata                     | ✅ Standard              |
| `c2pa-python`                    | Content Credentials library             | Reading and verifying C2PA              | ✅                       |
| `invisible-watermark`            | Open watermark library                  | Detecting SD's invisible watermark      | ⚠️ From memory         |
| Gradio / Streamlit               | Quick UIs that run on your own computer | Prototype app (**turn telemetry off!**) | ✅                       |
| PySide6 / Tkinter                | Desktop window toolkits                 | A native offline app                    | ✅                       |
| ONNX Runtime                     | Fast model runner                       | Speeding up CPU inference               | ✅                       |
| Figma                            | Design tool                             | Clickable prototypes                    | ✅ Free for education    |
| LuLu / Little Snitch / Wireshark | Network monitors                        | Proving nothing leaves the device       | ✅ (LuLu is free, macOS) |
| Google Colab                     | Free cloud GPU notebooks                | Embeddings of**public** datasets only   | ✅                       |

### Datasets


| Dataset                   | What's in it                                                    | Use                           | Status                                                                               |
| --------------------------- | ----------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------- |
| Unbiased GenImage         | Corrected version of GenImage                                   | Training (subset)             | ✅[link](https://www.unbiased-genimage.org)                                          |
| Community Forensics-Small | Images from many generators + shareable real images             | Training                      | ✅[link](https://huggingface.co/datasets/OwensLab/CommunityForensics-Small)          |
| Synthbuster               | 9 AI tools including DALL·E 3, Firefly, Midjourney             | Testing                       | ✅[link](https://zenodo.org/records/10066460)                                        |
| Chameleon                 | Hard, realistic AI images                                       | Testing                       | ✅ (from the AIDE paper)                                                             |
| Deepfake-Eval-2024        | Real-world 2024 deepfakes (1,975 images)                        | Testing, if access is allowed | ✅[link](https://github.com/nuriachandra/Deepfake-Eval-2024) ⚠️ check access terms |
| Our own set               | Team photos + images from the newest AI tools + WhatsApp copies | Testing                       | To build                                                                             |

### Detectors (for Approach A)


| Detector                         | Year    | Status                           |
| ---------------------------------- | --------- | ---------------------------------- |
| UnivFD                           | 2023    | ✅                               |
| B-Free                           | 2025    | ✅ Code public                   |
| Community Forensics              | 2025    | ✅ Paper · ⚠️ confirm weights |
| AIDE                             | 2025    | ✅ Paper · ⚠️ confirm weights |
| AEROBLADE (training-free)        | 2024    | ✅ Code public                   |
| CNNDetection                     | 2020    | ⚠️ Old, GAN-era                |
| Hugging Face community detectors | various | ⚠️ Unvetted                    |

---

<a id="s14"></a>

## ✅ 14. Beginner pitfalls checklist

**Detector and data**

- [ ]  Real and fake images go through **identical** format and size processing (the [Fake or JPEG?](#p-foj) trap)
- [ ]  Thresholds are chosen on a **validation** set, never on the final test set
- [ ]  At least some AI tools in the test set were **never seen in training**
- [ ]  We tested on **real WhatsApp copies**, not just clean images
- [ ]  We report error rates **per group**, not a single accuracy number
- [ ]  We use the **exact preprocessing** each pretrained model expects

**Privacy and security**

- [ ]  Streamlit `gatherUsageStats = false` / Gradio `GRADIO_ANALYTICS_ENABLED=False` / never `share=True`
- [ ]  `HF_HUB_OFFLINE=1` after setup
- [ ]  Model weights loaded safely (`weights_only=True` or safetensors) and checked by hash
- [ ]  Network monitor shows **zero** connections during use
- [ ]  No leftover images or thumbnails on disk after closing

**User studies**

- [ ]  Ethics application submitted *before* any study
- [ ]  Consent form covers everything Lecture 3 lists
- [ ]  Every study piloted first
- [ ]  Participants debriefed after seeing scripted or wrong results
- [ ]  No disturbing images and no identifiable people without consent

**Communication**

- [ ]  We never say "Real" or "Fake". We say "No signs of AI found" and "Signs of AI found"
- [ ]  Every result has a caveat, next steps, date and model version
- [ ]  Colour is never the only signal

---

<a id="s15"></a>

## 📖 15. Glossary


| Term                                   | Plain meaning                                                                                 |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **AI-generated image**                 | An image created (fully or mostly) by an AI tool from a prompt or another input               |
| **Detector**                           | A program that outputs a score for "how likely is this AI-made?"                              |
| **Score / threshold**                  | The detector outputs a number from 0 to 1; a threshold is the cut-off where we switch answers |
| **False positive (false alarm)**       | A real photo labelled as AI: a*false accusation*                                              |
| **False negative (miss)**              | An AI image that wasn't caught:*false reassurance*                                            |
| **Base rate**                          | How common something is to begin with (e.g. what % of checked images are really AI)           |
| **Bayes' rule**                        | The maths for updating beliefs with evidence; explains the base-rate trap (Lecture 5)         |
| **AUC / AUROC**                        | A single 0.5–1.0 number for how well scores separate two groups (0.5 = coin flip)            |
| **Calibration**                        | Whether "70%" really means right 70% of the time                                              |
| **Embedding**                          | A list of numbers a model uses to describe an image                                           |
| **CLIP / DINOv2**                      | Large pretrained image models whose embeddings capture what an image looks like and shows     |
| **Linear probe / logistic regression** | A very simple classifier trained on top of embeddings                                         |
| **Generalization**                     | Working on things*not* seen in training (e.g. new AI tools)                                   |
| **Training-free / zero-shot**          | Detecting without training on fake examples                                                   |
| **Metadata / EXIF**                    | Hidden info stored in an image file (camera, date, software)                                  |
| **C2PA / Content Credentials**         | A signed record inside a file describing how it was made                                      |
| **Watermark**                          | A hidden signal embedded in an image to mark its origin                                       |
| **Abstain / "Can't tell"**             | The system refuses to guess when evidence is weak                                             |
| **White-box attack**                   | An attack where the attacker has the model and can test against it freely                     |
| **Adversarial example**                | An image changed slightly and deliberately to fool a model                                    |
| **Liar's dividend**                    | Dismissing real evidence as fake because fakes exist                                          |
| **Automation bias / over-reliance**    | Trusting a computer's answer too much, even when it's wrong                                   |
| **Implied truth effect**               | Assuming unlabelled items are true because some items got warning labels                      |
| **Mental model**                       | A person's simplified picture of how a system works (Lecture 4)                               |
| **Wizard of Oz**                       | A prototype whose "smart" responses are secretly scripted or controlled by the researchers    |
| **Think-aloud**                        | Participants say their thoughts out loud while using a prototype                              |
| **Critical incident**                  | A moment where the user makes no progress or goes wrong (Lecture 3)                           |
| **SUS**                                | System Usability Scale: a 10-question usability score out of 100                              |
| **Thematic analysis**                  | Finding recurring themes in interview data by tagging and grouping                            |
| **Horizontal / vertical prototype**    | Horizontal = all screens, little works; vertical = one feature works fully (Lecture 3)        |
| **Fidelity**                           | How close a prototype is to the real thing (paper = low, working app = high)                  |
| **Confidence interval**                | A range showing how uncertain a measured number is                                            |
| **Telemetry**                          | Usage data an app silently sends to its developers                                            |
| **Pickle / safetensors**               | Ways to save model weights. Pickle can hide executable code; safetensors can't                |

---

<sub>Prepared as a Phase 1 brainstorm for the Usable Security & Privacy group project. ✅ = checked online on 30 Sep 2026; ⚠️ = from memory, so verify before citing. Estimates of speed and accuracy are guesses to be replaced by our own measurements.</sub>
