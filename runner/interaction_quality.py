"""Validate HY response structure without re-deciding its semantic classification."""
FACT_KEYS=('in_scope','regular_choices','replacement_interaction','independent_gameplay')
STATUS=('yes','no','unknown')

def validate_facts(product,require=False,require_review=False,decisive=False):
    facts=product.get('interaction_facts')
    if facts is None and not require:return []
    if not isinstance(facts,dict):raise ValueError('Missing interaction facts')
    for key in FACT_KEYS:
        item=facts.get(key)
        if not isinstance(item,dict) or item.get('status') not in STATUS:raise ValueError('Invalid interaction fact: '+key)
        if not isinstance(item.get('basis'),str) or not item['basis'].strip():raise ValueError('Missing interaction fact basis: '+key)
    if require_review:
        review=product.get('quality_review')
        if not isinstance(review,dict) or review.get('decision') not in ('confirmed','corrected','insufficient'):raise ValueError('Missing independent quality review')
        if not isinstance(review.get('issues'),list) or any(not isinstance(x,str) for x in review['issues']):raise ValueError('Invalid quality review issues')
        if not isinstance(review.get('reason'),str) or not review['reason'].strip():raise ValueError('Missing quality review reason')
    for mechanism in product.get('mechanisms',[]):
        if require and mechanism.get('structure_role') not in ('reading','regular_choice','replaces_choices','independent_loop','support','unknown'):raise ValueError('Missing mechanism structure role')
        if require and (not isinstance(mechanism.get('basis'),str) or not mechanism['basis'].strip()):raise ValueError('Missing mechanism factual basis')
    return []

def apply_quality(product,issues,require_review=False,decisive=False):
    if not product.get('interaction_facts'):return product
    product['quality_checks']={'consistency_issues':list(issues),'review_completed':require_review,'classification_policy':'model','human_verified':False}
    return product
