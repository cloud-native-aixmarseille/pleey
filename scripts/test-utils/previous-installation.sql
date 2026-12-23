-- Synthetic retained state from the release before the native runtime cutover.
INSERT INTO users (id, username, updated_at) VALUES
('00000000-0000-4000-8000-000000000001', 'Host', now()),
('00000000-0000-4000-8000-000000000002', 'Player', now());
INSERT INTO user_authentications (user_id, email, password, updated_at) VALUES
(
    '00000000-0000-4000-8000-000000000001',
    'host@example.test',
    '$2b$disabled-synthetic',
    now()
),
(
    '00000000-0000-4000-8000-000000000002',
    'player@example.test',
    '$2b$disabled-synthetic',
    now()
);
INSERT INTO user_sessions (
    id, user_id, refresh_token_hash, refresh_token_expires_at
) VALUES
(
    gen_random_uuid(),
    '00000000-0000-4000-8000-000000000001',
    'revoked-synthetic-session',
    now() + interval '1 day'
);
INSERT INTO organizations (id, name, updated_at) VALUES (
    '00000000-0000-4000-8000-000000000003', 'Retained organization', now()
);
INSERT INTO organization_members (
    id, organization_id, user_id, role, updated_at
) VALUES
(
    gen_random_uuid(),
    '00000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000001',
    'owner',
    now()
);
INSERT INTO projects (id, organization_id, name, updated_at) VALUES
(
    '00000000-0000-4000-8000-000000000004',
    '00000000-0000-4000-8000-000000000003',
    'Retained project',
    now()
);
INSERT INTO games (id, project_id, type, title, updated_at) VALUES
(
    '00000000-0000-4000-8000-000000000005',
    '00000000-0000-4000-8000-000000000004',
    'quiz',
    'Retained quiz',
    now()
);
INSERT INTO quizzes (id, game_id, updated_at) VALUES
(
    '00000000-0000-4000-8000-000000000006',
    '00000000-0000-4000-8000-000000000005',
    now()
);
INSERT INTO parties (
    id,
    game_id,
    host_id,
    pin,
    status,
    password_hash,
    settings,
    theme_document,
    context,
    updated_at
) VALUES
(
    '00000000-0000-4000-8000-000000000007',
    '00000000-0000-4000-8000-000000000005',
    '00000000-0000-4000-8000-000000000001',
    '123456',
    'ended',
    '$2b$disabled-party',
    '{}',
    '{}',
    '{"retained":true}',
    now()
);
INSERT INTO guests (id, username, avatar_seed, updated_at) VALUES
(
    '00000000-0000-4000-8000-000000000008',
    'Retained guest',
    'synthetic-avatar',
    now()
);
INSERT INTO scores (
    id, party_id, user_id, guest_id, points, context, updated_at
) VALUES
(
    gen_random_uuid(),
    '00000000-0000-4000-8000-000000000007',
    '00000000-0000-4000-8000-000000000002',
    NULL,
    1200,
    '{"stageHistory":[{"earnedPoints":1200}]}',
    now()
),
(
    gen_random_uuid(),
    '00000000-0000-4000-8000-000000000007',
    NULL,
    '00000000-0000-4000-8000-000000000008',
    800,
    '{"stageHistory":[{"earnedPoints":800}]}',
    now()
);

-- A retained native PNG must move to durable file storage before activation.
INSERT INTO media (id, mime_type, content, updated_at) VALUES (
    '00000000-0000-4000-8000-000000000010', 'image/png',
    decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAACXBIWXMAAAPo'
        || 'AAAD6AG1e1JrAAAAD0lEQVQImWP4jwQYiOMAANuQL9HsugRzAAAAAElFTkSuQmCC',
        'base64'
    ),
    now()
);
INSERT INTO questions (
    id, quiz_id, position, question_text, type, question_media_id, updated_at
) VALUES (
    '00000000-0000-4000-8000-000000000011',
    '00000000-0000-4000-8000-000000000006',
    0,
    'Retained image question',
    'single-choice',
    '00000000-0000-4000-8000-000000000010', now()
);
