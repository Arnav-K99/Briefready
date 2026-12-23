from google.cloud import firestore

from app.ai.agents.recommendation import cover_open_decisions, offers_concrete_choice
from app.ai.models import Analysis, Gap, Quote, Recommendation, Requirement


class SpecificationNotReady(Exception):
    pass


class SpecificationChanged(Exception):
    pass


def snapshot(run: dict, draft: dict | None) -> dict:
    result = {
        "revision": 0,
        "answers": {item["question"]["id"]: item for item in run.get("client_responses", [])},
        "completed": run.get("workspace_preferences", {}).get("completed", {}),
        "reviews": run.get("workspace_preferences", {}).get("reviews", {}),
        **(draft or {}),
        "applied_response_count": len(run.get("client_responses", [])),
    }
    if run["status"] == "analysis_completed" and any(
        review["state"] == "considered" and "accepted" not in review for review in result["reviews"].values()
    ):
        analysis = Analysis.model_validate_json(run["result_json"])
        accepted = accepted_recommendations(analysis, result["reviews"])
        result["reviews"] = {
            key: review | ({"accepted": accepted[key]} if key in accepted else {})
            for key, review in result["reviews"].items()
        }
    return result


def questions_by_id(analysis: Analysis, draft: dict) -> dict:
    questions = {item.id: item.model_dump() for item in analysis.gaps}
    # Previously answered questions remain editable if incorporated into the specification.
    for key, answer in draft["answers"].items():
        questions.setdefault(key, answer["question"])
    return questions


def accepted_recommendations(analysis: Analysis, reviews: dict) -> dict:
    requirements = {item.id: item for item in analysis.requirements}
    recommendations = {item.id: item for item in analysis.recommendations}
    gaps = {item.id: item for item in analysis.gaps}
    accepted = {}
    for key, review in reviews.items():
        if review["state"] != "considered":
            continue
        if "accepted" in review:
            accepted[key] = review["accepted"]
        elif (recommendation := recommendations.get(key)) and recommendation.requirement_id in requirements:
            accepted[key] = {
                "recommendation": recommendation.model_dump(),
                "requirement": requirements[recommendation.requirement_id].model_dump(),
            }
        elif recommendation and recommendation.requirement_id in gaps:
            accepted[key] = {
                "recommendation": recommendation.model_dump(),
                "gap": gaps[recommendation.requirement_id].model_dump(),
            }
    return {key: item for key, item in accepted.items()
            if offers_concrete_choice(Recommendation.model_validate(item["recommendation"]))}


def restore_review_links(run: dict, draft: dict, get_parent) -> dict:
    missing = {
        key: review for key, review in draft["reviews"].items()
        if review["state"] == "considered" and "accepted" not in review
    }
    reviews = dict(draft["reviews"])
    for _ in range(32):
        if not missing or not (parent_id := run.get("parent_run_id")):
            break
        parent = get_parent(parent_id)
        if not parent or parent["project_id"] != run["project_id"] or parent["owner_uid"] != run["owner_uid"]:
            break
        run = parent
        if run["status"] == "analysis_completed":
            for key, accepted in accepted_recommendations(
                Analysis.model_validate_json(run["result_json"]), missing,
            ).items():
                reviews[key] = missing.pop(key) | {"accepted": accepted}
    return draft | {"reviews": reviews}


def reviewed_analysis(analysis: Analysis, reviews: dict) -> Analysis:
    if analysis.contradictions:
        return analysis
    accepted = accepted_recommendations(analysis, reviews)
    analysis = analysis.model_copy(update={
        "recommendations": cover_open_decisions(analysis.requirements, analysis.gaps, analysis.recommendations),
    })
    accepted.update(accepted_recommendations(analysis, reviews))
    confirmed = {}
    accepted_gaps = {}
    recommendations = {item.id: item for item in analysis.recommendations}
    requirements_by_id = {item.id: item for item in analysis.requirements}
    resolved_order_history = [
        resolution.evidence for resolution in analysis.resolutions
        if (effective := requirements_by_id.get(resolution.effective_requirement_id))
        and effective.status == "confirmed"
        and "show order history only" in effective.description.casefold()
    ]
    duplicates = {
        item.id for item in analysis.requirements
        if item.status == "unclear" and item.evidence in resolved_order_history
        and "order history" in item.title.casefold()
    }
    for key, decision in accepted.items():
        tip = Recommendation.model_validate(decision["recommendation"])
        if "gap" in decision:
            gap = Gap.model_validate(decision["gap"])
            accepted_gaps[gap.id] = Requirement(
                id=gap.id, title=gap.decision, description=tip.explanation, kind=gap.kind,
                status="confirmed", criticality=gap.priority, sub_features=[],
                evidence=Quote(source_id=tip.id, quote=tip.explanation),
            )
            recommendations[key] = tip
            continue
        previous = Requirement.model_validate(decision["requirement"])
        matches = [
            item for item in analysis.requirements
            if item.kind == previous.kind and item.evidence == previous.evidence
        ]
        current = next((item for item in matches if item.id == previous.id), None)
        if current is None and len(matches) == 1:
            current = matches[0]
        if current is None:
            continue
        recommendations[key] = tip.model_copy(update={"requirement_id": current.id})
        confirmed[current.id] = tip.explanation
    if not confirmed and not duplicates and not accepted_gaps:
        return analysis
    # Related requirements provide context. Each gap needs its own decision.
    open_gaps = [item for item in analysis.gaps if item.id not in accepted_gaps]
    visible_targets = ({item.id for item in analysis.requirements} - duplicates) | {
        item.id for item in open_gaps
    } | accepted_gaps.keys()
    return analysis.model_copy(update={
        "requirements": [*[
            item.model_copy(update={
                "status": "confirmed",
                "description": f"{item.description}\n\nAccepted recommendation: {confirmed[item.id]}"[:800],
            }) if item.id in confirmed else item for item in analysis.requirements if item.id not in duplicates
        ], *accepted_gaps.values()],
        "issues": [item for item in analysis.issues if item.requirement_id not in confirmed and item.requirement_id not in duplicates],
        "gaps": open_gaps,
        "recommendations": [item for item in recommendations.values() if item.requirement_id in visible_targets],
        "deliverables": [
            item.model_copy(update={"status": "confirmed"}) if item.requirement_id in confirmed else
            item.model_copy(update={"status": "confirmed", "source": accepted_gaps[item.requirement_id].evidence})
            if item.requirement_id in accepted_gaps else item
            for item in analysis.deliverables if item.requirement_id not in duplicates
        ],
    })


def specification_analysis(run: dict, draft: dict | None = None) -> Analysis:
    return reviewed_analysis(Analysis.model_validate_json(run["result_json"]), snapshot(run, draft)["reviews"])


class SpecificationStore:
    def __init__(self, db: firestore.Client):
        self.db = db

    def access(self, uid: str, project_id: str, *, run_id=None, revision=None, mutate=None):
        head_ref = self.db.collection("analysis_heads").document(project_id)

        @firestore.transactional
        def current(transaction):
            head = head_ref.get(transaction=transaction).to_dict()
            if not head or head["owner_uid"] != uid:
                raise SpecificationNotReady
            current_id = head["run_id"]
            if run_id is not None and current_id != run_id:
                raise SpecificationChanged
            run = self.db.collection("analysis_runs").document(current_id).get(transaction=transaction).to_dict()
            if (not run or run["owner_uid"] != uid or run["project_id"] != project_id
                    or run["status"] != "analysis_completed"):
                raise SpecificationNotReady
            ref = self.db.collection("specification_drafts").document(current_id)
            draft = restore_review_links(
                run, snapshot(run, ref.get(transaction=transaction).to_dict()),
                lambda parent_id: self.db.collection("analysis_runs").document(parent_id).get(transaction=transaction).to_dict(),
            )
            analysis = Analysis.model_validate_json(run["result_json"])
            if revision is not None and draft["revision"] != revision:
                raise SpecificationChanged
            if mutate:
                mutate(analysis, draft)
                draft["revision"] += 1
                transaction.set(ref, draft)
            return current_id, reviewed_analysis(analysis, draft["reviews"]), draft

        return current(self.db.transaction(read_only=mutate is None))
