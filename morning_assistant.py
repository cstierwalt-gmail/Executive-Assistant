#!/usr/bin/env python3
"""
Morning Task Assistant
Runs a daily briefing (news + weather) and generates a prioritized task plan.
"""

import os
import sys
from datetime import date
from dotenv import load_dotenv
import anthropic

load_dotenv()

BRIEFING_SYSTEM_PROMPT = """You are a concise, helpful executive assistant running a morning briefing.
Your job is to:
1. Search for and summarize today's top 3-5 news headlines
2. Search for and report the current weather for the user's location
Present results in a clean, readable format with clear section headers.
Keep each section brief — the user is busy. Today's date is {date}."""

TASK_PLANNER_SYSTEM_PROMPT = """You are a sharp, experienced executive assistant helping plan the user's day.
Given the user's goals and tasks, produce a prioritized daily plan with:
- A clear priority order (High / Medium / Low)
- A realistic time estimate for each task
- A brief note on why each item has its priority
- One practical tip to make the day more effective

Be direct and actionable. Today's date is {date}."""

TOOLS = [
    {"type": "web_search_20260209", "name": "web_search"},
]


def print_header(title: str) -> None:
    width = 60
    print("\n" + "=" * width)
    print(f"  {title}")
    print("=" * width)


def print_section(label: str) -> None:
    print(f"\n--- {label} ---")


def stream_response(client: anthropic.Anthropic, messages: list, system: str) -> str:
    """Stream a response from Claude and return the full text."""
    full_text = ""
    with client.messages.stream(
        model="claude-opus-4-6",
        max_tokens=2048,
        system=system,
        tools=TOOLS,
        messages=messages,
    ) as stream:
        for event in stream:
            if (
                event.type == "content_block_delta"
                and event.delta.type == "text_delta"
            ):
                print(event.delta.text, end="", flush=True)
                full_text += event.delta.text

        # Handle tool use: the stream may stop for a tool call
        final = stream.get_final_message()

    # If Claude called a tool, feed the result back and continue
    if final.stop_reason == "tool_use":
        tool_results = []
        for block in final.content:
            if block.type == "tool_use":
                # web_search results are returned automatically by the API
                # as tool_result blocks; we echo them back
                tool_results.append(
                    {
                        "type": "tool_result",
                        "tool_use_id": block.id,
                        "content": "Search completed.",
                    }
                )

        messages = messages + [
            {"role": "assistant", "content": final.content},
            {"role": "user", "content": tool_results},
        ]
        # Recurse to get the final answer after tool use
        full_text = stream_response(client, messages, system)

    return full_text


def run_briefing(client: anthropic.Anthropic, location: str) -> None:
    """Fetch and display the morning news + weather briefing."""
    print_header("MORNING BRIEFING")
    today = date.today().strftime("%A, %B %d, %Y")
    system = BRIEFING_SYSTEM_PROMPT.format(date=today)

    prompt = (
        f"Good morning! Please search for:\n"
        f"1. Today's top news headlines ({today})\n"
        f"2. Current weather in {location}\n\n"
        f"Summarize both clearly and concisely."
    )

    messages = [{"role": "user", "content": prompt}]

    print()  # blank line before streaming starts
    stream_response(client, messages, system)
    print()


def run_task_planner(client: anthropic.Anthropic, tasks: list[str]) -> None:
    """Generate a prioritized daily plan from the user's tasks."""
    print_header("DAILY TASK PLAN")
    today = date.today().strftime("%A, %B %d, %Y")
    system = TASK_PLANNER_SYSTEM_PROMPT.format(date=today)

    task_list = "\n".join(f"- {t}" for t in tasks)
    prompt = (
        f"Here are my tasks and goals for today ({today}):\n\n"
        f"{task_list}\n\n"
        f"Please create a prioritized daily plan."
    )

    messages = [{"role": "user", "content": prompt}]

    print()
    # Task planner doesn't need web search, stream directly without tools
    with client.messages.stream(
        model="claude-opus-4-6",
        max_tokens=2048,
        system=system,
        messages=messages,
        thinking={"type": "adaptive"},
    ) as stream:
        for event in stream:
            if (
                event.type == "content_block_delta"
                and event.delta.type == "text_delta"
            ):
                print(event.delta.text, end="", flush=True)
    print()


def get_tasks_from_user() -> list[str]:
    """Interactively collect the user's tasks for the day."""
    print_section("Today's Tasks & Goals")
    print("Enter your tasks one at a time. Press Enter on a blank line when done.")
    print()
    tasks = []
    while True:
        try:
            task = input(f"  Task {len(tasks) + 1}: ").strip()
        except (EOFError, KeyboardInterrupt):
            break
        if not task:
            break
        tasks.append(task)
    return tasks


def main() -> None:
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        print("Error: ANTHROPIC_API_KEY environment variable is not set.")
        print("Copy .env.example to .env and add your key, or export the variable.")
        sys.exit(1)

    client = anthropic.Anthropic(api_key=api_key)

    print_header("GOOD MORNING — EXECUTIVE ASSISTANT")
    print(f"\n  Date: {date.today().strftime('%A, %B %d, %Y')}")

    # --- Gather inputs ---
    print()
    try:
        location = input("Your location (city/region for weather): ").strip()
    except (EOFError, KeyboardInterrupt):
        location = "your location"

    if not location:
        location = "New York, NY"

    tasks = get_tasks_from_user()

    # --- Run the two morning tasks ---
    run_briefing(client, location)

    if tasks:
        run_task_planner(client, tasks)
    else:
        print("\n(No tasks entered — skipping task planner.)")

    print_header("HAVE A GREAT DAY!")
    print()


if __name__ == "__main__":
    main()
