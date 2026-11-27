/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/anchor_staking_token.json`.
 */
export type AnchorStakingToken = {
  "address": "622xVyjYR8WRx4WcsoFhonE46PmVfcszreZ1nTA12Rnz",
  "metadata": {
    "name": "anchorStakingToken",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Anchor SPL token staking program"
  },
  "instructions": [
    {
      "name": "acceptAdmin",
      "discriminator": [
        112,
        42,
        45,
        90,
        116,
        181,
        13,
        170
      ],
      "accounts": [
        {
          "name": "newAdmin",
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "addReward",
      "discriminator": [
        4,
        114,
        188,
        164,
        149,
        249,
        198,
        237
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "rewardMint"
        },
        {
          "name": "vaultAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              }
            ]
          }
        },
        {
          "name": "rewardVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "vaultAuthority"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "rewardMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "rewardConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  119,
                  97,
                  114,
                  100,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "rewardMint"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        },
        {
          "name": "rent",
          "address": "SysvarRent111111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "rewardRatePerSecond",
          "type": "u64"
        }
      ]
    },
    {
      "name": "beginClose",
      "discriminator": [
        42,
        2,
        204,
        207,
        91,
        89,
        124,
        252
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "poolState",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "claimReward",
      "discriminator": [
        149,
        95,
        181,
        242,
        94,
        90,
        158,
        162
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "rewardMint"
        },
        {
          "name": "vaultAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              }
            ]
          }
        },
        {
          "name": "userStake",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "rewardConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  119,
                  97,
                  114,
                  100,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "rewardMint"
              }
            ]
          }
        },
        {
          "name": "userRewardEntry",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  114,
                  101,
                  119,
                  97,
                  114,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "user"
              },
              {
                "kind": "account",
                "path": "rewardConfig"
              }
            ]
          }
        },
        {
          "name": "rewardVault",
          "writable": true
        },
        {
          "name": "userRewardTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "closePool",
      "discriminator": [
        140,
        189,
        209,
        23,
        239,
        62,
        239,
        11
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "vaultAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              }
            ]
          }
        },
        {
          "name": "stakingVault",
          "writable": true
        },
        {
          "name": "adminStakingTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "closeUserRewardEntry",
      "discriminator": [
        223,
        144,
        178,
        161,
        141,
        29,
        237,
        53
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "userStake",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "rewardConfig",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  119,
                  97,
                  114,
                  100,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "reward_config.reward_mint",
                "account": "rewardConfig"
              }
            ]
          }
        },
        {
          "name": "userRewardEntry",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  114,
                  101,
                  119,
                  97,
                  114,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "user"
              },
              {
                "kind": "account",
                "path": "rewardConfig"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "closeUserStake",
      "discriminator": [
        174,
        85,
        143,
        99,
        76,
        100,
        99,
        26
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "userStake",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "emergencyWithdraw",
      "discriminator": [
        239,
        45,
        203,
        64,
        150,
        73,
        218,
        92
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "vaultAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              }
            ]
          }
        },
        {
          "name": "userStake",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "stakingVault",
          "writable": true
        },
        {
          "name": "userStakingTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "fundRewardVault",
      "discriminator": [
        9,
        198,
        202,
        115,
        106,
        247,
        227,
        119
      ],
      "accounts": [
        {
          "name": "funder",
          "writable": true,
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "rewardConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  119,
                  97,
                  114,
                  100,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "reward_config.reward_mint",
                "account": "rewardConfig"
              }
            ]
          }
        },
        {
          "name": "funderRewardTokenAccount",
          "writable": true
        },
        {
          "name": "rewardVault",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initUserReward",
      "discriminator": [
        223,
        203,
        140,
        156,
        117,
        249,
        241,
        149
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "rewardConfig",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  119,
                  97,
                  114,
                  100,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "reward_config.reward_mint",
                "account": "rewardConfig"
              }
            ]
          }
        },
        {
          "name": "userRewardEntry",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  114,
                  101,
                  119,
                  97,
                  114,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "user"
              },
              {
                "kind": "account",
                "path": "rewardConfig"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "initializePool",
      "discriminator": [
        95,
        180,
        10,
        172,
        84,
        174,
        232,
        40
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true,
          "signer": true
        },
        {
          "name": "stakingMint"
        },
        {
          "name": "vaultAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              }
            ]
          }
        },
        {
          "name": "stakingVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "vaultAuthority"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "stakingMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        },
        {
          "name": "rent",
          "address": "SysvarRent111111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "minStakeDuration",
          "type": "i64"
        }
      ]
    },
    {
      "name": "pause",
      "discriminator": [
        211,
        22,
        221,
        251,
        74,
        121,
        193,
        47
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "poolState",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "removeReward",
      "discriminator": [
        208,
        115,
        143,
        26,
        159,
        97,
        59,
        232
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "rewardMint"
        },
        {
          "name": "vaultAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              }
            ]
          }
        },
        {
          "name": "rewardVault",
          "writable": true
        },
        {
          "name": "rewardConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  119,
                  97,
                  114,
                  100,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "rewardMint"
              }
            ]
          }
        },
        {
          "name": "adminRewardTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "stake",
      "discriminator": [
        206,
        176,
        202,
        18,
        200,
        209,
        179,
        108
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "stakingMint",
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "vaultAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              }
            ]
          }
        },
        {
          "name": "userStakingTokenAccount",
          "writable": true
        },
        {
          "name": "stakingVault",
          "writable": true
        },
        {
          "name": "userStake",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "stakeWithLock",
      "discriminator": [
        27,
        83,
        107,
        36,
        62,
        167,
        163,
        175
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "stakingMint",
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "vaultAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              }
            ]
          }
        },
        {
          "name": "userStakingTokenAccount",
          "writable": true
        },
        {
          "name": "stakingVault",
          "writable": true
        },
        {
          "name": "userStake",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "lockDuration",
          "type": "i64"
        }
      ]
    },
    {
      "name": "transferAdmin",
      "discriminator": [
        42,
        242,
        66,
        106,
        228,
        10,
        111,
        156
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "poolState",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "newAdmin",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "unpause",
      "discriminator": [
        169,
        144,
        4,
        38,
        10,
        141,
        188,
        255
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "poolState",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "unstake",
      "discriminator": [
        90,
        95,
        107,
        42,
        205,
        124,
        50,
        225
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "stakingMint",
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "vaultAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              }
            ]
          }
        },
        {
          "name": "userStake",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "stakingVault",
          "writable": true
        },
        {
          "name": "userStakingTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "updateBoostConfig",
      "discriminator": [
        60,
        36,
        79,
        238,
        182,
        143,
        245,
        1
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "poolState",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "maxBoostBps",
          "type": "u32"
        },
        {
          "name": "boostMaxPeriod",
          "type": "i64"
        }
      ]
    },
    {
      "name": "updateRewardRate",
      "discriminator": [
        105,
        157,
        0,
        185,
        21,
        144,
        163,
        159
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "rewardConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  119,
                  97,
                  114,
                  100,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "reward_config.reward_mint",
                "account": "rewardConfig"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "newRewardRatePerSecond",
          "type": "u64"
        }
      ]
    },
    {
      "name": "withdrawReward",
      "discriminator": [
        191,
        187,
        176,
        137,
        9,
        25,
        187,
        244
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "poolState"
          ]
        },
        {
          "name": "poolState",
          "writable": true
        },
        {
          "name": "vaultAuthority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  95,
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              }
            ]
          }
        },
        {
          "name": "rewardConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  119,
                  97,
                  114,
                  100,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "poolState"
              },
              {
                "kind": "account",
                "path": "reward_config.reward_mint",
                "account": "rewardConfig"
              }
            ]
          }
        },
        {
          "name": "rewardVault",
          "writable": true
        },
        {
          "name": "adminRewardTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "poolState",
      "discriminator": [
        247,
        237,
        227,
        245,
        215,
        195,
        222,
        70
      ]
    },
    {
      "name": "rewardConfig",
      "discriminator": [
        163,
        174,
        98,
        80,
        230,
        119,
        69,
        64
      ]
    },
    {
      "name": "userRewardEntry",
      "discriminator": [
        125,
        13,
        191,
        251,
        184,
        15,
        87,
        227
      ]
    },
    {
      "name": "userStake",
      "discriminator": [
        102,
        53,
        163,
        107,
        9,
        138,
        87,
        153
      ]
    }
  ],
  "events": [
    {
      "name": "adminTransferProposedEvent",
      "discriminator": [
        71,
        85,
        100,
        58,
        178,
        123,
        116,
        206
      ]
    },
    {
      "name": "adminTransferredEvent",
      "discriminator": [
        158,
        233,
        64,
        41,
        184,
        122,
        98,
        76
      ]
    },
    {
      "name": "boostConfigUpdatedEvent",
      "discriminator": [
        131,
        195,
        6,
        99,
        79,
        74,
        105,
        42
      ]
    },
    {
      "name": "claimEvent",
      "discriminator": [
        93,
        15,
        70,
        170,
        48,
        140,
        212,
        219
      ]
    },
    {
      "name": "emergencyWithdrawEvent",
      "discriminator": [
        177,
        61,
        254,
        20,
        145,
        18,
        188,
        237
      ]
    },
    {
      "name": "poolClosedEvent",
      "discriminator": [
        76,
        55,
        28,
        161,
        130,
        142,
        226,
        133
      ]
    },
    {
      "name": "poolClosingEvent",
      "discriminator": [
        46,
        176,
        16,
        253,
        176,
        60,
        149,
        156
      ]
    },
    {
      "name": "poolInitializedEvent",
      "discriminator": [
        249,
        103,
        129,
        77,
        214,
        169,
        88,
        24
      ]
    },
    {
      "name": "poolPausedEvent",
      "discriminator": [
        64,
        89,
        81,
        0,
        157,
        164,
        150,
        122
      ]
    },
    {
      "name": "poolUnpausedEvent",
      "discriminator": [
        158,
        19,
        36,
        126,
        11,
        193,
        154,
        173
      ]
    },
    {
      "name": "rewardAddedEvent",
      "discriminator": [
        37,
        185,
        95,
        34,
        144,
        49,
        194,
        91
      ]
    },
    {
      "name": "rewardRateUpdatedEvent",
      "discriminator": [
        189,
        122,
        13,
        1,
        203,
        28,
        107,
        119
      ]
    },
    {
      "name": "rewardRemovedEvent",
      "discriminator": [
        88,
        44,
        80,
        179,
        158,
        171,
        114,
        229
      ]
    },
    {
      "name": "rewardSurplusRecoveredEvent",
      "discriminator": [
        24,
        87,
        72,
        151,
        23,
        14,
        68,
        154
      ]
    },
    {
      "name": "rewardVaultFundedEvent",
      "discriminator": [
        150,
        16,
        67,
        5,
        188,
        234,
        110,
        44
      ]
    },
    {
      "name": "rewardWithdrawnEvent",
      "discriminator": [
        4,
        188,
        172,
        228,
        102,
        43,
        76,
        171
      ]
    },
    {
      "name": "rewardsExhaustedEvent",
      "discriminator": [
        14,
        128,
        132,
        155,
        123,
        11,
        249,
        201
      ]
    },
    {
      "name": "stakeEvent",
      "discriminator": [
        226,
        134,
        188,
        173,
        19,
        33,
        75,
        175
      ]
    },
    {
      "name": "stakingSurplusRecoveredEvent",
      "discriminator": [
        20,
        94,
        162,
        155,
        234,
        16,
        20,
        34
      ]
    },
    {
      "name": "unstakeEvent",
      "discriminator": [
        162,
        104,
        137,
        228,
        81,
        3,
        79,
        197
      ]
    },
    {
      "name": "userRewardEntryClosedEvent",
      "discriminator": [
        219,
        121,
        151,
        38,
        32,
        236,
        31,
        17
      ]
    },
    {
      "name": "userRewardEntryCreatedEvent",
      "discriminator": [
        153,
        225,
        8,
        4,
        44,
        57,
        62,
        45
      ]
    },
    {
      "name": "userStakeClosedEvent",
      "discriminator": [
        175,
        33,
        58,
        147,
        197,
        229,
        169,
        154
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "poolPaused",
      "msg": "The staking pool is paused"
    },
    {
      "code": 6001,
      "name": "invalidAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6002,
      "name": "mathOverflow",
      "msg": "Integer overflow or underflow"
    },
    {
      "code": 6003,
      "name": "invalidTimestamp",
      "msg": "Current timestamp is earlier than the previous update timestamp"
    },
    {
      "code": 6004,
      "name": "insufficientRewardVaultBalance",
      "msg": "Reward vault balance is insufficient"
    },
    {
      "code": 6005,
      "name": "noRewardsToClaim",
      "msg": "No rewards are available to claim"
    },
    {
      "code": 6006,
      "name": "unstakeAmountExceedsBalance",
      "msg": "Unstake amount exceeds the user's staked balance"
    },
    {
      "code": 6007,
      "name": "unauthorized",
      "msg": "Caller is not authorized"
    },
    {
      "code": 6008,
      "name": "invalidStakingMint",
      "msg": "Invalid staking mint"
    },
    {
      "code": 6009,
      "name": "invalidRewardMint",
      "msg": "Invalid reward mint"
    },
    {
      "code": 6010,
      "name": "invalidTokenOwner",
      "msg": "Invalid token account owner"
    },
    {
      "code": 6011,
      "name": "invalidStakingVault",
      "msg": "Invalid staking vault"
    },
    {
      "code": 6012,
      "name": "invalidRewardVault",
      "msg": "Invalid reward vault"
    },
    {
      "code": 6013,
      "name": "invalidVaultAuthority",
      "msg": "Invalid vault authority"
    },
    {
      "code": 6014,
      "name": "invalidUserStake",
      "msg": "Invalid user stake account"
    },
    {
      "code": 6015,
      "name": "cooldownNotMet",
      "msg": "Minimum stake duration has not been met"
    },
    {
      "code": 6016,
      "name": "poolNotClosed",
      "msg": "Pool cannot be closed: remaining staked tokens or vault balances"
    },
    {
      "code": 6017,
      "name": "invalidRewardConfig",
      "msg": "Reward config does not belong to this pool"
    },
    {
      "code": 6018,
      "name": "duplicateRewardMint",
      "msg": "Reward mint already added to this pool"
    },
    {
      "code": 6019,
      "name": "maxRewardsReached",
      "msg": "Maximum number of reward tokens reached"
    },
    {
      "code": 6020,
      "name": "rewardVaultNotEmpty",
      "msg": "Reward vault still has balance, withdraw before removing"
    },
    {
      "code": 6021,
      "name": "invalidUserRewardEntry",
      "msg": "Invalid user reward entry"
    },
    {
      "code": 6022,
      "name": "invalidBoostConfig",
      "msg": "Invalid boost configuration: max_boost_bps must be >= 10000"
    },
    {
      "code": 6023,
      "name": "invalidAdmin",
      "msg": "Invalid admin address: cannot be the zero address"
    },
    {
      "code": 6024,
      "name": "rewardsExhausted",
      "msg": "Reward emission is exhausted; administrator must fund and resume"
    },
    {
      "code": 6025,
      "name": "alreadyPaused",
      "msg": "Pool is already paused"
    },
    {
      "code": 6026,
      "name": "alreadyActive",
      "msg": "Pool is already active"
    },
    {
      "code": 6027,
      "name": "insufficientRewardBudget",
      "msg": "Enabled reward config has no free budget"
    },
    {
      "code": 6028,
      "name": "poolClosing",
      "msg": "Pool is permanently closing"
    },
    {
      "code": 6029,
      "name": "alreadyClosing",
      "msg": "Pool has already entered closing"
    },
    {
      "code": 6030,
      "name": "outstandingUserAccounts",
      "msg": "User accounts remain open; finalize is not allowed"
    },
    {
      "code": 6031,
      "name": "unsettledUserAccount",
      "msg": "User position or reward entry is not fully settled"
    }
  ],
  "types": [
    {
      "name": "adminTransferProposedEvent",
      "docs": [
        "管理员转移提议事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "currentAdmin",
            "type": "pubkey"
          },
          {
            "name": "proposedAdmin",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "adminTransferredEvent",
      "docs": [
        "管理员转移完成事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "oldAdmin",
            "type": "pubkey"
          },
          {
            "name": "newAdmin",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "boostConfigUpdatedEvent",
      "docs": [
        "Boost 配置更新事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "maxBoostBps",
            "type": "u32"
          },
          {
            "name": "boostMaxPeriod",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "claimEvent",
      "docs": [
        "领取奖励事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "rewardMint",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "emergencyWithdrawEvent",
      "docs": [
        "紧急取回事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "poolClosedEvent",
      "docs": [
        "池子关闭事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "poolClosingEvent",
      "docs": [
        "永久停发并进入清算期；此时尚未销毁池账户。"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "poolInitializedEvent",
      "docs": [
        "池子初始化事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "stakingMint",
            "type": "pubkey"
          },
          {
            "name": "stakingVault",
            "type": "pubkey"
          },
          {
            "name": "minStakeDuration",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "poolPausedEvent",
      "docs": [
        "池子暂停事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "poolState",
      "docs": [
        "PoolState — 池子状态账户",
        "",
        "存储质押池的配置和运行时状态。",
        "奖励相关配置拆分到独立的 RewardConfig 账户，支持多种奖励 token。"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "stakingMint",
            "type": "pubkey"
          },
          {
            "name": "stakingVault",
            "type": "pubkey"
          },
          {
            "name": "vaultAuthorityBump",
            "type": "u8"
          },
          {
            "name": "totalStaked",
            "type": "u64"
          },
          {
            "name": "paused",
            "type": "bool"
          },
          {
            "name": "rewardsExhausted",
            "docs": [
              "奖励预算耗尽是独立于管理员暂停的状态；补款不会自动清除。"
            ],
            "type": "bool"
          },
          {
            "name": "exhaustedAt",
            "type": "i64"
          },
          {
            "name": "minStakeDuration",
            "type": "i64"
          },
          {
            "name": "pendingAdmin",
            "type": "pubkey"
          },
          {
            "name": "rewardCount",
            "type": "u8"
          },
          {
            "name": "maxBoostBps",
            "docs": [
              "旧版连续 Boost 配置，保留账户兼容字段，固定档位不再读取。"
            ],
            "type": "u32"
          },
          {
            "name": "boostMaxPeriod",
            "docs": [
              "旧版连续 Boost 周期，固定档位不再读取。"
            ],
            "type": "i64"
          },
          {
            "name": "totalBoostedShares",
            "docs": [
              "所有用户的 boosted_amount 之和"
            ],
            "type": "u64"
          },
          {
            "name": "closing",
            "docs": [
              "P2-B：不可逆的清算期标记，优先于暂停和预算耗尽。"
            ],
            "type": "bool"
          },
          {
            "name": "openUserStakes",
            "docs": [
              "尚未关闭的用户账户数量，供 Finalize 链上校验。"
            ],
            "type": "u32"
          },
          {
            "name": "openRewardEntries",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "poolUnpausedEvent",
      "docs": [
        "池子恢复事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "rewardAddedEvent",
      "docs": [
        "奖励配置添加事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "rewardConfig",
            "type": "pubkey"
          },
          {
            "name": "rewardMint",
            "type": "pubkey"
          },
          {
            "name": "rewardVault",
            "type": "pubkey"
          },
          {
            "name": "rewardRatePerSecond",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "rewardConfig",
      "docs": [
        "RewardConfig — 每种奖励 token 的配置账户",
        "",
        "PDA seeds: [\"reward_config\", pool.key(), reward_mint.key()]",
        "每个池子可以有多个 RewardConfig，每个对应一种奖励 token。"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "rewardMint",
            "type": "pubkey"
          },
          {
            "name": "rewardVault",
            "type": "pubkey"
          },
          {
            "name": "rewardRatePerSecond",
            "type": "u64"
          },
          {
            "name": "accRewardPerShare",
            "type": "u128"
          },
          {
            "name": "lastRewardTime",
            "type": "i64"
          },
          {
            "name": "freeBudget",
            "docs": [
              "尚未释放的已授权资金；直接转入 vault 的 token 不计入此项。"
            ],
            "type": "u64"
          },
          {
            "name": "reservedUnclaimed",
            "docs": [
              "已释放但尚未支付的资金，包含尚不能领取的取整余量。"
            ],
            "type": "u64"
          },
          {
            "name": "settledPendingTotal",
            "docs": [
              "已结算到各用户 Pending、但尚未领取的总额。"
            ],
            "type": "u64"
          },
          {
            "name": "emittedTotal",
            "type": "u128"
          },
          {
            "name": "paidTotal",
            "type": "u128"
          },
          {
            "name": "forfeitedTotal",
            "type": "u128"
          },
          {
            "name": "dustReclaimedTotal",
            "docs": [
              "全池份额归零后回收的索引取整余量。"
            ],
            "type": "u128"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "rewardRateUpdatedEvent",
      "docs": [
        "奖励费率更新事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "rewardConfig",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "oldRewardRatePerSecond",
            "type": "u64"
          },
          {
            "name": "newRewardRatePerSecond",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "rewardRemovedEvent",
      "docs": [
        "奖励配置移除事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "rewardConfig",
            "type": "pubkey"
          },
          {
            "name": "rewardMint",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "rewardSurplusRecoveredEvent",
      "docs": [
        "最终清算时由管理员回收未记账的奖励金库余额。"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "rewardConfig",
            "type": "pubkey"
          },
          {
            "name": "rewardMint",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "destination",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "rewardVaultFundedEvent",
      "docs": [
        "奖励金库充值事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "rewardConfig",
            "type": "pubkey"
          },
          {
            "name": "funder",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "rewardWithdrawnEvent",
      "docs": [
        "管理员取回奖励事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "rewardConfig",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "rewardsExhaustedEvent",
      "docs": [
        "懒结算首次确认预算耗尽时发出；实际耗尽时间可能早于本笔交易。"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "exhaustedAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "stakeEvent",
      "docs": [
        "质押事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "userTotalStaked",
            "type": "u64"
          },
          {
            "name": "poolTotalStaked",
            "type": "u64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "stakingSurplusRecoveredEvent",
      "docs": [
        "最终销户时由管理员回收未记账的质押金库余额。"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "stakingMint",
            "type": "pubkey"
          },
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "destination",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "unstakeEvent",
      "docs": [
        "赎回事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "userRemainingStaked",
            "type": "u64"
          },
          {
            "name": "poolTotalStaked",
            "type": "u64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "userRewardEntry",
      "docs": [
        "UserRewardEntry — 用户在某种奖励 token 上的记账账户",
        "",
        "PDA seeds: [\"user_reward\", user.key(), reward_config.key()]",
        "每个用户在每个 RewardConfig 上有唯一的一个 UserRewardEntry。"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "rewardConfig",
            "type": "pubkey"
          },
          {
            "name": "rewardDebt",
            "docs": [
              "精确债务分子：boosted_shares × acc_reward_per_share，不提前除以 SCALE。"
            ],
            "type": "u128"
          },
          {
            "name": "rewardFraction",
            "docs": [
              "历次结算未满一个奖励最小单位的分子余量，范围 [0, SCALE)。"
            ],
            "type": "u64"
          },
          {
            "name": "pendingReward",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "userRewardEntryClosedEvent",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "rewardConfig",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "userRewardEntryCreatedEvent",
      "docs": [
        "用户奖励条目初始化事件"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "rewardConfig",
            "type": "pubkey"
          },
          {
            "name": "userRewardEntry",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "userStake",
      "docs": [
        "UserStake — 用户质押状态账户",
        "",
        "PDA seeds: [\"user_stake\", pool.key(), user.key()]",
        "只记录质押金额，奖励信息拆分到 UserRewardEntry。"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "lastStakeTime",
            "type": "i64"
          },
          {
            "name": "initialStakeTime",
            "docs": [
              "旧版时间字段，固定档位不依赖此字段。"
            ],
            "type": "i64"
          },
          {
            "name": "lockDuration",
            "docs": [
              "固定锁仓档位与当前解锁时刻；到期后倍率不自动下降。"
            ],
            "type": "i64"
          },
          {
            "name": "unlockTime",
            "type": "i64"
          },
          {
            "name": "boostBps",
            "type": "u32"
          },
          {
            "name": "boostedShares",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "userStakeClosedEvent",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "poolState",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          }
        ]
      }
    }
  ]
};
