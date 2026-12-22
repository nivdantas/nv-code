# Orchestrator

NV-CODE creates one Orchestrator for each environment. Open it from the top of the web or desktop sidebar. An app running on one of your computers shows only that computer's Orchestrator. A browser that runs on none of them shows one row per connected environment, with its host. On mobile, open the Orchestrator thread in **No project**.

Ask the Orchestrator to coordinate work across projects. It picks a provider and model for each task and launches a worker in the right project. Its panel shows its workers, standing instructions, and notes. You can edit the instructions and notes there.

When one of its local workers finishes, fails, or needs input, the Orchestrator is told and can follow up. It can search its notes and past threads to recall earlier work. To follow work on another environment, open that environment's Orchestrator on its own computer or ask for a status check by thread link.

The Orchestrator stays in **No project** and stays active. Use `/clear` for a fresh conversation. Its instructions and notes live on the host, so they survive compaction, restarts, and switching devices. When a finished turn leaves its context above 100K tokens on Claude or Codex, NV-CODE compacts it automatically.
