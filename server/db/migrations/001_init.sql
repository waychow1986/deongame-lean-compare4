CREATE TABLE users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  xiangqi_rating integer NOT NULL DEFAULT 1000 CHECK (xiangqi_rating >= 0),
  chips bigint NOT NULL DEFAULT 1000,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rooms (
  id uuid PRIMARY KEY,
  game text NOT NULL,
  mode text NOT NULL,
  status text NOT NULL,
  owner_user_id bigint REFERENCES users(id) ON DELETE SET NULL,
  state jsonb NOT NULL,
  version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

CREATE TABLE room_members (
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id bigint NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  seat integer NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE xiangqi_games (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL,
  mode text NOT NULL,
  red_user_id bigint,
  black_user_id bigint,
  outcome text NOT NULL,
  reason text NOT NULL,
  red_rating_delta integer,
  black_rating_delta integer,
  ply_count integer NOT NULL,
  started_at timestamptz,
  ended_at timestamptz NOT NULL DEFAULT now(),
  notice_pending_user_id bigint
);

CREATE TABLE poker_hands (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id uuid NOT NULL,
  hand_no integer NOT NULL,
  settlement jsonb NOT NULL,
  ended_at timestamptz NOT NULL DEFAULT now()
);
