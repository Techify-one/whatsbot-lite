"""Version 1 intention registration contract; administrative enablement is separate."""
from typing import Any
import re
from pydantic import BaseModel, Field, ConfigDict
from typing import Literal

class IntentDefinition(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[a-z][a-z0-9_]{0,99}$")
    name: str = Field(min_length=1,max_length=120)
    description: str = Field(default="",max_length=3000)
    positive_examples: list[str] = Field(default_factory=list,max_length=30)
    negative_examples: list[str] = Field(default_factory=list,max_length=30)
    enabled: bool = False
    priority: int = Field(default=0,ge=-100,le=100)
    min_confidence: float = Field(default=.9,ge=.5,le=1)
    contacts: list[str] = Field(default_factory=list,max_length=1000)
    allow_all_contacts: bool = False
    allow_groups: bool = False
    groups: list[str] = Field(default_factory=list,max_length=1000)
    action_type: Literal["text", "tool", "plugin"] = "tool"
    response_text: str = Field(default="", max_length=12000)
    action_plugin_id: str | None = Field(default=None, pattern=r"^[a-z][a-z0-9_]{0,31}$")
    tools: list[str] = Field(default_factory=list,max_length=30)
    tool_parameters: dict = Field(default_factory=dict)
    instructions: str = Field(default="",max_length=12000)
    # Files the task may send to the contact; see agent/intent_attachments.py.
    attachments: list[dict] = Field(default_factory=list,max_length=10)
    required_capabilities: list[str] = Field(default_factory=list,max_length=30)
    required_data: list[str] = Field(default_factory=list,max_length=30)
    success_criteria: str = Field(default="",max_length=3000)
    cancel_criteria: str = Field(default="",max_length=3000)
    timeout_seconds: int = Field(default=0,ge=0,le=86400)
    policy: Literal["automatic","contact_confirmation","owner_approval","deny"] = "owner_approval"
    ambiguous_policy: Literal["silent","owner_approval"] = "silent"
    agent_id: str | None = None
    plugin_id: str | None = None
    contract_version: int = Field(default=1,ge=1,le=1)

def validate_definition(data: Any, available_tools: Any, *, plugin_id: Any=None, tool_plugins: dict | None=None) -> dict:
    definition=IntentDefinition.model_validate(data).model_dump()
    if any(not re.fullmatch(r"[0-9-]+@g\.us", group) for group in definition["groups"]):
        raise ValueError("Grupo autorizado inválido.")
    definition["groups"] = list(dict.fromkeys(definition["groups"]))
    action_type=definition['action_type']
    if action_type=='text':
        if definition['tools'] or definition['tool_parameters']:
            raise ValueError('Resposta de texto não pode selecionar ferramentas.')
        if definition['enabled'] and not definition['response_text'].strip():
            raise ValueError('Informe o texto da resposta antes de habilitar a intenção.')
    elif action_type=='plugin':
        selected_plugin=definition['action_plugin_id']
        if not selected_plugin:
            raise ValueError('Selecione o plugin responsável pela ação.')
        names={name for name,pid in (tool_plugins or {}).items()
               if pid==selected_plugin and name in available_tools}
        if not names:
            raise ValueError('O plugin selecionado não possui ferramentas disponíveis.')
        if set(definition['tools'])-names:
            raise ValueError('As ferramentas devem pertencer ao plugin selecionado e estar disponíveis.')
        # Persist a concrete authorization snapshot; never resolve dynamically for old tasks.
        definition['tools']=sorted(names)
        if len(names)>30:
            raise ValueError('O plugin excede o limite de 30 ferramentas por intenção.')
    from agent import intent_attachments
    definition["attachments"]=intent_attachments.normalize(definition["attachments"])
    names={intent_attachments.fold(a["name"]) for a in definition["attachments"]}
    for cited in intent_attachments.cited_names(definition["response_text"]+"\n"+definition["instructions"]):
        if intent_attachments.fold(cited) not in names:
            raise ValueError(f"As instruções citam o arquivo “{cited}”, que não está anexado a esta intenção.")
    if definition["agent_id"] not in (None, "", "default"):
        raise ValueError("Executor não suportado. Use o agente padrão (default).")
    if any(len(x)>2000 for x in definition["positive_examples"]+definition["negative_examples"]):
        raise ValueError("Exemplos devem ter até 2.000 caracteres.")
    if set(definition["tool_parameters"])-set(definition["tools"]):
        raise ValueError("Parâmetros só podem ser definidos para ferramentas selecionadas.")
    if definition["enabled"]:
        missing=set(definition["tools"])-set(available_tools)
        if missing: raise ValueError("Ferramentas indisponíveis: "+", ".join(sorted(missing)))
        if not definition["contacts"] and not definition["allow_all_contacts"] and not (definition["allow_groups"] and definition["groups"]):
            raise ValueError("Escolha contatos ou autorize explicitamente todos os contatos.")
    if plugin_id:
        if not definition["id"].startswith(plugin_id+"_"):
            raise ValueError("ID de intenção do plugin deve começar com seu prefixo.")
        definition["plugin_id"]=plugin_id
        definition["enabled"]=False
    return definition

def register_plugin_intents(registry: Any, handler: Any) -> None:
    from db.repositories import intent_repo
    handler.intent_tool_metadata={}
    for plugin in registry.loaded.values():
        meta=plugin.manifest.raw.get("intent_tools", {})
        names={schema["function"]["name"] for schema,_ in plugin.tools}
        if isinstance(meta,dict):
            for name,value in meta.items():
                if name in names and isinstance(value,dict):
                    effect=value.get("effect","write")
                    handler.intent_tool_metadata[name]={"effect": effect if effect in {"read","write"} else "write", "capability":str(value.get("capability","")),"idempotent":value.get("idempotent") is True}
        declarations=plugin.manifest.raw.get("intents", [])
        if not isinstance(declarations,list): continue
        for declaration in declarations:
            try:
                definition=validate_definition(declaration,names,plugin_id=plugin.id,tool_plugins={name:plugin.id for name in names})
                if set(definition["tools"])-names: continue
                if not intent_repo.get_intent(definition["id"]): intent_repo.save_intent(definition)
            except (ValueError,TypeError):
                import logging
                logging.getLogger(__name__).warning("Invalid intention declaration in plugin %s",plugin.id)
