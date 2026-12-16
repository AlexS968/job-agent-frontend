"""One-shot adapter for the pinned browser fixture's post-activation seed."""
import json


class ActivationSeed:
    def __init__(self, database):
        self.database = database
        self.completed = None
        self.pending = None
        self.runs = 0

    def __getattr__(self, name):
        return getattr(self.database, name)

    def bind(self, original):
        def handle(event, context):
            result = original(event, context)
            if event['rawPath'] == '/feedback' and result['statusCode'] in (200, 201):
                body = json.loads(result['body'])
                if body.get('request', {}).get('action') == 'skills_v2_activate':
                    if body['saved'] is not True or body['request'] != json.loads(event['body']):
                        raise ValueError('Activation receipt mismatch')
                    self.pending = (body['request'], body['revision'], body['replayed'])
            return result
        return handle

    def sql(self, statement):
        if self.pending is None:
            return self.database.sql(statement)
        request, revision, replay = self.pending
        self.pending = None
        if not (statement.lstrip().startswith('INSERT INTO skill_public_requirements(')
                and 'INSERT INTO skill_match_calculations(' in statement):
            raise ValueError('Unexpected fixture activation step')
        identity = (request, revision, statement)
        if self.completed is not None:
            if replay is not True or identity != self.completed:
                raise ValueError('Inconsistent activation replay')
            return []
        if replay is not False:
            raise ValueError('Activation seed missing before replay')
        rows = self.database.sql(statement)
        self.completed = identity
        self.runs += 1
        return rows
