#!/usr/bin/env python3
"""
Computes all quantitative statistics used in the Usability Study Report
from the three raw data CSVs in this folder. Re-run after replacing the
CSVs with real participant data to regenerate analysis_results.json.
"""
import csv
import json
import statistics
from collections import defaultdict

TASK_CSV = "data_task_performance.csv"
SURVEY_CSV = "data_survey_responses.csv"
DEMO_CSV = "data_prestudy_demographics.csv"

SUS_ODD = [1, 3, 5, 7, 9]
SUS_EVEN = [2, 4, 6, 8, 10]


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def sus_score(row):
    total = 0
    for i in SUS_ODD:
        total += int(row[f"SUS{i}"]) - 1
    for i in SUS_EVEN:
        total += 5 - int(row[f"SUS{i}"])
    return total * 2.5


def main():
    tasks = read_csv(TASK_CSV)
    survey = read_csv(SURVEY_CSV)
    demo = read_csv(DEMO_CSV)

    results = {}

    # ---- Task performance ----
    by_task = defaultdict(list)
    for row in tasks:
        by_task[row["task_id"]].append(row)

    task_stats = {}
    for tid, rows in sorted(by_task.items()):
        n = len(rows)
        strict_success = sum(1 for r in rows if r["outcome"] == "Success")
        with_difficulty = sum(1 for r in rows if r["outcome"] == "Success_with_difficulty")
        recovered = sum(1 for r in rows if r["outcome"] == "Failure_recovered")
        failure = sum(1 for r in rows if r["outcome"] == "Failure")
        completed = strict_success + with_difficulty + recovered
        times = [int(r["time_seconds"]) for r in rows]
        errors = [int(r["errors"]) for r in rows]
        ease = [int(r["ease_rating"]) for r in rows]
        task_stats[tid] = {
            "task_name": rows[0]["task_name"],
            "n": n,
            "success_no_difficulty": strict_success,
            "success_with_difficulty": with_difficulty,
            "failure_recovered": recovered,
            "failure": failure,
            "completion_rate_pct": round(100 * completed / n, 1),
            "clean_success_rate_pct": round(100 * strict_success / n, 1),
            "avg_time_seconds": round(statistics.mean(times), 1),
            "median_time_seconds": statistics.median(times),
            "max_time_seconds": max(times),
            "total_errors": sum(errors),
            "avg_errors": round(statistics.mean(errors), 2),
            "avg_ease_rating": round(statistics.mean(ease), 2),
        }
    results["task_stats"] = task_stats

    all_completed = sum(t["success_no_difficulty"] + t["success_with_difficulty"] + t["failure_recovered"] for t in task_stats.values())
    all_n = sum(t["n"] for t in task_stats.values())
    results["overall_completion_rate_pct"] = round(100 * all_completed / all_n, 1)
    all_clean = sum(t["success_no_difficulty"] for t in task_stats.values())
    results["overall_clean_success_rate_pct"] = round(100 * all_clean / all_n, 1)
    results["overall_avg_ease_rating"] = round(
        statistics.mean(int(r["ease_rating"]) for r in tasks), 2)
    results["total_errors_all_tasks"] = sum(int(r["errors"]) for r in tasks)

    # ---- SUS ----
    sus_scores = {}
    for row in survey:
        sus_scores[row["participant_id"]] = sus_score(row)
    results["sus_scores"] = sus_scores
    results["sus_average"] = round(statistics.mean(sus_scores.values()), 1)
    results["sus_stdev"] = round(statistics.stdev(sus_scores.values()), 1)
    results["sus_min"] = min(sus_scores.values())
    results["sus_max"] = max(sus_scores.values())

    # ---- Custom Likert items ----
    custom_items = ["C1_trust_payment", "C2_clarity_next_step", "C3_control_undo",
                     "C4_status_tracking_clarity", "C5_understood_data_stored", "C6_comfort_daily_use"]
    custom_avgs = {}
    for item in custom_items:
        vals = [int(row[item]) for row in survey]
        custom_avgs[item] = {
            "average": round(statistics.mean(vals), 2),
            "min": min(vals),
            "max": max(vals),
            "values": vals,
        }
    results["custom_item_stats"] = custom_avgs

    # ---- Demographics quick facts ----
    results["n_participants"] = len(demo)
    results["avg_app_comfort"] = round(statistics.mean(int(r["app_comfort_1to5"]) for r in demo), 2)
    results["avg_privacy_concern"] = round(statistics.mean(int(r["privacy_concern_1to5"]) for r in demo), 2)
    results["avg_canteen_visits_per_week"] = round(statistics.mean(int(r["canteen_visits_per_week"]) for r in demo), 1)

    with open("analysis_results.json", "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)

    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
