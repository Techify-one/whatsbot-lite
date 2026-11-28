"""Exercise actual planner and AGNO construction without provider calls."""
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

from agent.intent_runtime import IntentRuntime


def test_instruction_planner_builds_real_agent_without_tools(monkeypatch):
    from agno.agent import Agent
    from agent import agno_engine

    captured = {}
    real_build = agno_engine.build_runner

    def build(handler, prompt, functions, model_config=None):
        assert functions == {}
        captured['prompt'] = prompt
        runner = real_build(handler, prompt, functions, model_config=model_config)
        assert isinstance(runner, Agent)
        assert not runner.tools
        return runner

    async def arun(self, message, **kwargs):
        captured['input'] = message
        return SimpleNamespace(messages=[], content='{"reply":"Qual e-mail devo usar?","status":"waiting_contact"}')

    monkeypatch.setattr(agno_engine, 'build_runner', build)
    monkeypatch.setattr(Agent, 'arun', arun)
    monkeypatch.setattr(agno_engine, 'get_llm_session_id', lambda: 'offline-test')
    handler = SimpleNamespace(api_key='fake-key', model='fake-model', _tool_originals={}, _disabled_tools=set())
    runtime = IntentRuntime({}, handler, AsyncMock())
    instructions = 'Ofereça três horários fictícios e peça o e-mail para um teste.'
    task = {'payload': {'intent': {'action_type':'text', 'response_text':instructions, 'tools':[]},
                        'context':[{'role':'contact','text':'Quero agendar reunião'}]}}
    result = asyncio.run(runtime._plan(task, []))
    assert result == {'reply':'Qual e-mail devo usar?', 'status':'waiting_contact'}
    assert instructions in captured['prompt']
    assert 'fuso' not in captured['prompt'].lower()
    assert 'timezone_note' not in captured['input']
    assert 'Quero agendar reunião' in captured['input']
