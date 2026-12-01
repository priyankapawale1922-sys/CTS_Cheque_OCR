import '@servicenow/sdk/global'

declare global {
    namespace Now {
        namespace Internal {
            interface Keys extends KeysRegistry {
                explicit: {
                    '0a4b2fd983b0931036e374f6feaad371': {
                        table: 'sys_scope_privilege'
                        id: '0a4b2fd983b0931036e374f6feaad371'
                    }
                    '0e4b2fd983b0931036e374f6feaad350': {
                        table: 'sys_scope_privilege'
                        id: '0e4b2fd983b0931036e374f6feaad350'
                    }
                    '114bebd983b0931036e374f6feaad3da': {
                        table: 'sys_scope_privilege'
                        id: '114bebd983b0931036e374f6feaad3da'
                    }
                    '2c4bebd983b0931036e374f6feaad37c': {
                        table: 'sys_scope_privilege'
                        id: '2c4bebd983b0931036e374f6feaad37c'
                    }
                    '4a4b2fd983b0931036e374f6feaad36d': {
                        table: 'sys_scope_privilege'
                        id: '4a4b2fd983b0931036e374f6feaad36d'
                    }
                    '4a4b2fd983b0931036e374f6feaad37d': {
                        table: 'sys_scope_privilege'
                        id: '4a4b2fd983b0931036e374f6feaad37d'
                    }
                    '644bebd983b0931036e374f6feaad374': {
                        table: 'sys_scope_privilege'
                        id: '644bebd983b0931036e374f6feaad374'
                    }
                    '864b2fd983b0931036e374f6feaad379': {
                        table: 'sys_scope_privilege'
                        id: '864b2fd983b0931036e374f6feaad379'
                    }
                    '8a4b2fd983b0931036e374f6feaad34a': {
                        table: 'sys_scope_privilege'
                        id: '8a4b2fd983b0931036e374f6feaad34a'
                    }
                    '97666f9183b0931036e374f6feaad38b': {
                        table: 'sys_scope_privilege'
                        id: '97666f9183b0931036e374f6feaad38b'
                    }
                    '994bebd983b0931036e374f6feaad396': {
                        table: 'sys_scope_privilege'
                        id: '994bebd983b0931036e374f6feaad396'
                    }
                    api_cheque_ocr: {
                        table: 'sys_ws_definition'
                        id: '01525b3264c3407db6fc0a0ef01f6342'
                    }
                    b84bebd983b0931036e374f6feaad38f: {
                        table: 'sys_scope_privilege'
                        id: 'b84bebd983b0931036e374f6feaad38f'
                    }
                    ba4b2fd983b0931036e374f6feaad381: {
                        table: 'sys_scope_privilege'
                        id: 'ba4b2fd983b0931036e374f6feaad381'
                    }
                    ba4b2fd983b0931036e374f6feaad3dc: {
                        table: 'sys_scope_privilege'
                        id: 'ba4b2fd983b0931036e374f6feaad3dc'
                    }
                    bom_json: {
                        table: 'sys_module'
                        id: 'b35cb94e83de452ba0a7ff4551431dfe'
                    }
                    br_cheque_verification: {
                        table: 'sys_script'
                        id: 'bbd69df755d347a88a032f8127f8ef05'
                    }
                    c64b2fd983b0931036e374f6feaad375: {
                        table: 'sys_scope_privilege'
                        id: 'c64b2fd983b0931036e374f6feaad375'
                    }
                    c84beb9583b0931036e374f6feaad320: {
                        table: 'sys_scope_privilege'
                        id: 'c84beb9583b0931036e374f6feaad320'
                    }
                    d3662b598330931036e374f6feaad3da: {
                        table: 'sys_scope_privilege'
                        id: 'd3662b598330931036e374f6feaad3da'
                    }
                    dc0ba39583b0931036e374f6feaad3df: {
                        table: 'sys_scope_privilege'
                        id: 'dc0ba39583b0931036e374f6feaad3df'
                    }
                    e84bebd983b0931036e374f6feaad378: {
                        table: 'sys_scope_privilege'
                        id: 'e84bebd983b0931036e374f6feaad378'
                    }
                    ec0b27d983b0931036e374f6feaad33a: {
                        table: 'sys_scope_privilege'
                        id: 'ec0b27d983b0931036e374f6feaad33a'
                    }
                    evt_process_batch: {
                        table: 'sysevent_register'
                        id: 'a72e5fa20acd4c7aa83366e37d4e846f'
                    }
                    menu_cheque_ocr: {
                        table: 'sys_app_application'
                        id: '2be1ec87c5084aa08034292586a27f96'
                    }
                    mod_cheque_batches: {
                        table: 'sys_app_module'
                        id: '2c8389726fe24b93a386900314a25781'
                    }
                    mod_cheque_ocr_app: {
                        table: 'sys_app_module'
                        id: 'f74c2d669fc549f3bd29a30b8a803a13'
                    }
                    mod_cheque_records: {
                        table: 'sys_app_module'
                        id: '7daabf4779974bb5b07ce8ecdb72b373'
                    }
                    package_json: {
                        table: 'sys_module'
                        id: 'aea6774373cd4be4a1f7b9fce210b5cf'
                    }
                    param_cheques_image_scale: {
                        table: 'sys_ws_query_parameter'
                        id: '9a89b95ec2cf46ec9a52cebffb010c37'
                    }
                    prop_ocr_batch_max_cheques: {
                        table: 'sys_properties'
                        id: '6143c29c35054830aa0bf96eaf4cf01a'
                    }
                    prop_ocr_service_url: {
                        table: 'sys_properties'
                        id: 'a3fa8e72a686441dbc654fcfd577b54b'
                    }
                    prop_ocr_worker_max_pool_size: {
                        table: 'sys_properties'
                        id: '9d3982ef65ee4c4c9f47ae8cfadb1e00'
                    }
                    prop_ocr_worker_pool_size: {
                        table: 'sys_properties'
                        id: 'cf038b05abdf4f469cff1e0871dcb8dd'
                    }
                    route_cheques_batch_detail: {
                        table: 'sys_ws_operation'
                        id: '318b368aebc045d4a25e99fdde80bf5a'
                    }
                    route_cheques_batches: {
                        table: 'sys_ws_operation'
                        id: '1d15e1bcfdc64d5ea1611807e1e1ef44'
                    }
                    route_cheques_cheque: {
                        table: 'sys_ws_operation'
                        id: '25918c4063614b7e80a4c41522cd412f'
                    }
                    route_cheques_config: {
                        table: 'sys_ws_operation'
                        id: '7f972cd635b94ded8848cdfb95c22ef4'
                    }
                    route_cheques_file: {
                        table: 'sys_ws_operation'
                        id: '90d189324a7343d5a9ca3da2b094c90a'
                    }
                    route_cheques_image: {
                        table: 'sys_ws_operation'
                        id: '39c791516e22423c9c6918fb1ea857c7'
                    }
                    route_cheques_process: {
                        table: 'sys_ws_operation'
                        id: '41d97231baef44d59dbc50cf3dc865e6'
                    }
                    route_cheques_verify: {
                        table: 'sys_ws_operation'
                        id: '42d56d40f8d6419ab26762418b39819d'
                    }
                    sa_process_batch: {
                        table: 'sysevent_script_action'
                        id: '8322b53886cf40c8af1c39481496c408'
                    }
                    src_server_cheque_amountParser_ts: {
                        table: 'sys_module'
                        id: 'c53bba2c3f2543beaa4c2e59e1c53dac'
                    }
                    src_server_cheque_chequeEventHandlers_ts: {
                        table: 'sys_module'
                        id: 'e13546fc7ca04e0aacafe6daaef4f073'
                    }
                    src_server_cheque_chequeProcessingService_ts: {
                        table: 'sys_module'
                        id: '91d8c4b62d4a43038ff1202067f7cf03'
                    }
                    src_server_cheque_chequeQueryService_ts: {
                        table: 'sys_module'
                        id: 'a2cb64d25c13420eae0c6e0544492e22'
                    }
                    src_server_cheque_constants_ts: {
                        table: 'sys_module'
                        id: 'd000d9c94c6140958df15bfa3f34fd9e'
                    }
                    src_server_cheque_ocrServiceClient_ts: {
                        table: 'sys_module'
                        id: 'a9b04991cafb4d29b83107fda286d15b'
                    }
                    src_server_cheque_verificationBusinessRule_ts: {
                        table: 'sys_module'
                        id: '894506e6cb554f5195719bfb1d0c3eab'
                    }
                    'styles/global.css': {
                        table: 'sys_ux_theme_asset'
                        id: 'f321aaf0d32b43cbabddcd7d0afad6f8'
                    }
                }
                composite: [
                    {
                        table: 'sys_ui_element'
                        id: '00b752d559944526970c449cd47cb47b'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'ocr_duration_ms'
                            position: '24'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '011c5b65193f4baa8e88058967665892'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'total_files'
                            position: '3'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '048edbb4156549f6a3874b66008f503e'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'account_number'
                        }
                    },
                    {
                        table: 'sys_index'
                        id: '052120a270d448b080f86fe82ee66714'
                        key: {
                            logical_table_name: 'x_2093808_cts_appl_batch'
                            col_name_string: 'batch_id'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '093a12113600429c9eb76a3e38d9fcc6'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'verified_by'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '09bfdbed6a784209aaee78e1355e9009'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'ocr_service_url'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '0a28389f5610409db638098fd48995fe'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'amount_in_figures_confidence_percent'
                            position: '13'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '0b2bbee734a04bd1af1c4e5d6d8154ed'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'error_message'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ws_query_parameter_map'
                        id: '105df1b51a1f4007be6a8430e688832a'
                        key: {
                            web_service_operation: '39c791516e22423c9c6918fb1ea857c7'
                            web_service_query_parameter: '9a89b95ec2cf46ec9a52cebffb010c37'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '1156850f2b734362a5be1a9821cb161f'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'verified_account_number'
                            position: '17'
                        }
                    },
                    {
                        table: 'sys_ui_section'
                        id: '12075b8a41e1486495f8dac757c4bda9'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            caption: 'CTS Cheque Record'
                            view: {
                                id: 'Default view'
                                key: {
                                    name: 'NULL'
                                }
                            }
                            sys_domain: 'global'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '12d944d2307a469aa41d00e7c92807c5'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'total_amount_in_figures'
                            position: '12'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '15408737a3e04475b839fa8e8969cbee'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: '.end_split'
                            position: '25'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '15ab31f0016e498695e5f72206bb26fc'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'account_number'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '1889a0ed1637494e9b28c7864fce0d45'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'processing_time_seconds'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_choice'
                        id: '1a5f5e4774db45809d6426e3555eb23e'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'status'
                            value: 'PENDING'
                            language: 'en'
                            dependent_value: 'NULL'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '1acf29d38d6c4cbba8b21466ef45cce3'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'failed_count'
                        }
                    },
                    {
                        table: 'sys_ui_form_section'
                        id: '1bf70a08eb3447b1b4c9e5a0cafbe3d9'
                        key: {
                            sys_ui_form: {
                                id: '733ad6ce0dcc4589ba4d2eebe11d7dea'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '21043deb8914473a8e09ccc9b74faea4'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'ocr_start_time'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_choice'
                        id: '221b092eefaf4b68904f8732a66e9dd8'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'status'
                            value: 'PROCESSED'
                            language: 'en'
                            dependent_value: 'NULL'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '22a4e2aaf6fe45da8ca057d2b0e5fbc1'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'submitted_at'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '24f47e9ee1c44db0ad6073aeee9bc508'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'completed_at'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '25e14c0ed8f747889f2d923bcb7c9aea'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'needs_review'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '26d4e5662b934cf98ba11055d4c697cc'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'status'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '27814641dd054d07b6c6d6a060a8e956'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'NULL'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '27a4a752a1e644b2b61e5768373099a5'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'account_holder_name'
                            position: '8'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '2875501a551a4e6983ad5c96143f18e0'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'source_file_name'
                        }
                    },
                    {
                        table: 'sys_ui_section'
                        id: '28d480c87a6e4f8dad9539ab3800585a'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            caption: 'CTS Cheque Batch'
                            view: {
                                id: 'Default view'
                                key: {
                                    name: 'NULL'
                                }
                            }
                            sys_domain: 'global'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '2add139ed4d5476795eb2359a871e7f9'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'amount_in_words'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '2b909b8c47434402b8f85a6df9de264c'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'verified_by'
                            position: '18'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '2ba646c00a05416083262bfd1c954e82'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'ocr_duration_ms'
                        }
                    },
                    {
                        table: 'sys_ux_lib_asset'
                        id: '2bdb222109224eb1911dde921c0fa891'
                        key: {
                            name: 'x_2093808_cts_appl/main.js.map'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '2d045b790034457ca3b98cbf146a86eb'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'account_holder_confidence_percent'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '2e8f45f45fae4dc2964273ad2c56e6f0'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'total_cheques'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '30b70dc4b0a245a3845f902831ff90f1'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'amount_in_words_confidence_percent'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_index'
                        id: '31ee47d08b9743799b70d8504725f38a'
                        key: {
                            logical_table_name: 'x_2093808_cts_appl_record'
                            col_name_string: 'batch_id,cheque_id'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '32ee1a370ec646af9d9da10694d2028e'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'NULL'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '3484ca026b254e5fb48efce8bf1e16b3'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'attachment_sys_id'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '34ba18fcf56944e6babedea03f60b7ff'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'amount_in_words'
                            position: '26'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '35584136d9a1460f86f60b91a428fbec'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'verified_at'
                        }
                    },
                    {
                        table: 'sn_glider_source_artifact_m2m'
                        id: '36867dfaff8f4d388d6021f16e27ac24'
                        key: {
                            application_file: '2bdb222109224eb1911dde921c0fa891'
                            source_artifact: 'fbf20df360aa487e94a1386136f45dbb'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '378cfd8fef044d0ba8c525853eafb05d'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'source_file_name'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '37c7ca2ba8e84b16b77275c9eb82aabc'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'amount_in_words_confidence_percent'
                            position: '15'
                        }
                    },
                    {
                        table: 'sys_ui_form_section'
                        id: '383f9b44b4f34bccbe9bec87cad6b1e4'
                        key: {
                            sys_ui_form: {
                                id: 'd95fe774bd484938b735cc180aba77c7'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '39ba9fe8bd87438dab877772b754d7d4'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'ocr_end_time'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '3a2b49f53f444399bd3a400a86161972'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: '.begin_split'
                            position: '0'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '3a60e5bdbab842ec8e8a11b055ceea2d'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: '.split'
                            position: '14'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '3a6bf4dda93f4cb0a28b1235a4c14a90'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'cheque_date_confidence_percent'
                            position: '11'
                        }
                    },
                    {
                        table: 'ua_table_licensing_config'
                        id: '3b7d5a6c8d614032b6799760554de3c9'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '3bb3ef53125b47d28632b49613ebdb30'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'amount_in_words'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '3cc2059123ae4eb28903e5568655b5b8'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'verified_by'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '3dc2dca131474564a061710052696bad'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'processing_time_seconds'
                            position: '11'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '3dd64746dca047e38118890000de492d'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'processed_count'
                        }
                    },
                    {
                        table: 'sys_choice'
                        id: '3e23c07681c3487486596808a63459a2'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'status'
                            value: 'PROCESSING'
                            language: 'en'
                            dependent_value: 'NULL'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '3f989802ef4a4e5cb7090635f75100a6'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'source_file_name'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '418f22dd6899420dbcf2aafac7480919'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'submitted_at'
                            position: '9'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '4218bb54e58949b3a91be1b53b5b5c07'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'error_message'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '4796b054c9524ca0b7f4178da2e3888d'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'cheque_date'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '484aba356f7e43b0b8dbeea777b493d7'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'worker_threads'
                            position: '7'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '488e51d7ac184d23a79a90963a12a113'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'worker_threads'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '4aa34d4c03b44935bf273e4f3916ebb2'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'failed_count'
                            position: '6'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '4bef24fd4fb6437791f7dc502ae67f90'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'batch_id'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sn_glider_source_artifact_m2m'
                        id: '4c27a39a0d094ce99a2295f8e435481a'
                        key: {
                            application_file: '5e58b614c3fc440c8c0cd512507a46dc'
                            source_artifact: 'fbf20df360aa487e94a1386136f45dbb'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '4c303fc1316843f4be2e26d0ce4d641f'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'amount_in_figures'
                            position: '12'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '4c6ac7364e2a46d1a57bd3deff5775c5'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'total_amount_in_figures'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '4db4da73a584439fa7a5aa71018dbd4a'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'completed_at'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '507b2a244950429fae4b9f8261743670'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'total_files'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '5488365bcfd847dc81738dc2aa857fe6'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'verified_at'
                            position: '19'
                        }
                    },
                    {
                        table: 'sys_ux_lib_asset'
                        id: '5e58b614c3fc440c8c0cd512507a46dc'
                        key: {
                            name: 'x_2093808_cts_appl/main'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '5e89ea705d04483888cdef50cfad7fc2'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'worker_thread_name'
                            position: '20'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '6635dbaec14142199bef5c1d96c41379'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'ocr_service_url'
                            language: 'en'
                        }
                    },
                    {
                        table: 'ua_table_licensing_config'
                        id: '690d956e2fd8450e8a929303f9948826'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '6a36545adc9f46e582e1043e22dd2fb6'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: '.end_split'
                            position: '15'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '6b53537b284b4b4a98e0b9b77d2366a5'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'NULL'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '6da7bd8c87ab4c46acb45ca223319965'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'status'
                            position: '2'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '6f93016c8336485c8a33253709481ffa'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'submitted_at'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '70ec93c9bbf642f08ab30f7df0100c69'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: '.begin_split'
                            position: '0'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '72d834953854404ebbb46b51077dbf9a'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'batch_id'
                        }
                    },
                    {
                        table: 'sys_ui_form'
                        id: '733ad6ce0dcc4589ba4d2eebe11d7dea'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            view: {
                                id: 'Default view'
                                key: {
                                    name: 'NULL'
                                }
                            }
                            sys_domain: 'global'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '7a5002d69a004deaa4e1690f856473e8'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'cheque_date_confidence_percent'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '7a5620fd080845cf9724782c4f62cefb'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'batch_id'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '7a66c0f0912a4c57addd3301de93bf88'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'total_files'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_choice'
                        id: '7c45e104b6ba40578a98acf38f6c8002'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'status'
                            value: 'OCR_FAILED'
                            language: 'en'
                            dependent_value: 'NULL'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '7e61b80bafa14cfab51d05c48e35683c'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'verified_account_number'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '85c96886698c4bae86bd32c9cf1b3835'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'attachment_sys_id'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '86ff80d535644675bef651db33e6169f'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'processing_time_seconds'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '8760eded23eb43a89f9fb727fafb2532'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'ocr_service_url'
                            position: '14'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '88efe418743b4fe6b2208dbcc327dcc5'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'amount_in_figures_confidence_percent'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '88f728cdc27e4475a4e09c645b5270aa'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'verified_account_number'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '8988416248f54bfb9fe97b82c4f92ed6'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'cheque_id'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '8e3a31cd47c6451db964dfa7a4621d32'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'page_number'
                            position: '4'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '8f2c497c17e042768815e8306fbf58a3'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'worker_threads'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '90ed5f89cb4f45d8b59243456a48290e'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'status'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sn_glider_source_artifact_m2m'
                        id: '918d20c2f0564a389e69536c664ec577'
                        key: {
                            application_file: 'bec153f21b4241e18d76946f482b7d4d'
                            source_artifact: 'fbf20df360aa487e94a1386136f45dbb'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '919140312cd44c2c86a3674527bc3278'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'cheque_date_confidence_percent'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '941eca3c1010404587ff9cd9aa35f872'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'account_number_confidence_percent'
                            position: '7'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '95fbcf4f14cd4328836721da1e86787b'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'needs_review'
                            position: '16'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: '9de463a04b544c268a3653cd962a2fb7'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'status'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: '9e338fa6506f4e249638fea584e678ab'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'failed_count'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '9f517624b13844709876d34dd48af215'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'processed_count'
                            position: '5'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: '9f5538f621ce44788b7256a978855b2b'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'status'
                            position: '5'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'a0f4e389b1ac406980313f4bfab06a4b'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'amount_in_words_confidence_percent'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'a117e97b423a43d7aafdc1a592b6e6b3'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'amount_in_figures'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'a30476ad5fad463fa3273048c17eeb15'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'ocr_end_time'
                            position: '23'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'a422027c26384543aad0aa12bfc71752'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'total_amount_in_figures'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'a662e82829424e35a0dc83a24be14180'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'account_holder_name'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'a9ba981a348a47baac38055861ce6f80'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'source_file_name'
                            position: '3'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'ab8a84803e1e4368863ee573ba76ef0f'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'account_holder_name'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_choice_set'
                        id: 'ac76b7c4372c4d5f8197b03e5659afc4'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'status'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'ad9c3829936346d788f6355dac9b8de8'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'batch_id'
                            position: '1'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'adf72a826ee34cedaaa9bba6197eb02a'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'NULL'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'afd46fbbe86f43679b3c54f1899a9bf6'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'ocr_start_time'
                            position: '22'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'b05463d742a84db2b24babf30e44d613'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'source_file_name'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'b1dce2fafeee42bd98f04ffe6b9d9a43'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'storage_path'
                            position: '13'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'b36e4a4b7f144cc78c876c1b1f04508a'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'review_reasons'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'b638be08999b4616b4f6b3f23b1c86a4'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'page_number'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_choice'
                        id: 'b97c361fbabb4e0cbbb1d086af1635ee'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'status'
                            value: 'COMPLETED'
                            language: 'en'
                            dependent_value: 'NULL'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'b9b107c51cc44f918c7384a60e74835c'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'needs_review'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'bb453098bca84ad78d07de420613224f'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'total_cheques'
                            position: '4'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'bc3e63bbb8024e33865e03ecf93e3232'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'ocr_duration_ms'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_db_object'
                        id: 'bde68ea8b9604dba9fac72f47818d27a'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'be52d73aa48f4a6c9fec2ff02f39dfaa'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'error_message'
                        }
                    },
                    {
                        table: 'sys_ui_page'
                        id: 'bec153f21b4241e18d76946f482b7d4d'
                        key: {
                            endpoint: 'x_2093808_cts_appl_cheque_ocr.do'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'c045146344c949cc9a4076030afbfd48'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'ocr_end_time'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'c1b35fbb1093410fb98acc6beec74f7f'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'processed_count'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'c2468107fa47484d95e56c1eb3cdff99'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'account_number_confidence_percent'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'c3cba43a80814dd89b616d44e820ac1d'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'cheque_id'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'c55e5024b5f5491cbfe916adadb43666'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'worker_thread_name'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'c58c0c5a1a3c42b0b3d59f651cf18892'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'total_cheques'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'c7bda1ffd7ea4a0f8a56b9990b67f11e'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'review_reasons'
                            position: '27'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'cc5c2688bbf84bf19a0e13edd10fae89'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'storage_path'
                        }
                    },
                    {
                        table: 'sys_choice_set'
                        id: 'd320d3937dfe4204a3e1707b8482c42b'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'status'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'd4b8a59e32824a35ae45080d4bff552c'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'amount_in_figures_confidence_percent'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'd5e234d0fc2244e6bee5327aac659f65'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'account_holder_confidence_percent'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'd644a81c1bbc49d185af76d1ce9a6fa2'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'attachment_sys_id'
                            position: '21'
                        }
                    },
                    {
                        table: 'sys_ui_form'
                        id: 'd95fe774bd484938b735cc180aba77c7'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            view: {
                                id: 'Default view'
                                key: {
                                    name: 'NULL'
                                }
                            }
                            sys_domain: 'global'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'da49228892d742a5a0e193e219b878f1'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'source_file_name'
                            position: '16'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'daf9190215b44ac28d9f600c1f3dfbaf'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'account_number'
                            position: '6'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'dd4fc67a9e0e48079f8a1f27764175be'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'cheque_date'
                            position: '10'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'e0b3010224ad4af49e50dc7abf5138b0'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'cheque_id'
                            position: '2'
                        }
                    },
                    {
                        table: 'sys_choice'
                        id: 'e0ce13c21c204adabd65d04a7bb3d99b'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'status'
                            value: 'PROCESSING'
                            language: 'en'
                            dependent_value: 'NULL'
                        }
                    },
                    {
                        table: 'sys_db_object'
                        id: 'e1084ab137b24a7a93e253ba7a6003d0'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'e3eec803637647dba846f8c1a71e1ff3'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'amount_in_figures'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'e44a93065a13442aba05573e00978930'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'error_message'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'e70b19e27aab465eb13be3ae63665e9e'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: '.split'
                            position: '8'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'e71043eac9ee443794290179b4b3d15b'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'error_message'
                            position: '28'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'e89c03c325714c2c92fa00475deb53d1'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'completed_at'
                            position: '10'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'e926ca23dda14ce8b8675ee004704d51'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'account_number_confidence_percent'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'e9aad09f43904acf82d8796d24b270ee'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'worker_thread_name'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'ea35efbd4fd34ddab381882d1ef93f76'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'ocr_start_time'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'eb375cc0e90842e5a329a5171159c133'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'batch_id'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'ecf350525eb047d1a3789fcce7ea1c33'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'review_reasons'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'f16129e3bf034140b90f0cc3345f4a0e'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'cheque_date'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'f2ee0291a1ef474caa2b153d71adc929'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'status'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'f4298dbfcc6047afb321c9dbd9556971'
                        key: {
                            sys_ui_section: {
                                id: '12075b8a41e1486495f8dac757c4bda9'
                                key: {
                                    name: 'x_2093808_cts_appl_record'
                                    caption: 'CTS Cheque Record'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'account_holder_confidence_percent'
                            position: '9'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'f73bc5c1adf049cb96139986e643955f'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'error_message'
                            position: '17'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'f77d605be2d8467a99f58573e1817844'
                        key: {
                            name: 'x_2093808_cts_appl_batch'
                            element: 'storage_path'
                            language: 'en'
                        }
                    },
                    {
                        table: 'sys_dictionary'
                        id: 'f96e8ff21d004716afd566f24a132c95'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'page_number'
                        }
                    },
                    {
                        table: 'sys_ui_element'
                        id: 'fa73df08121e4dc09bdd3b21f9b3feef'
                        key: {
                            sys_ui_section: {
                                id: '28d480c87a6e4f8dad9539ab3800585a'
                                key: {
                                    name: 'x_2093808_cts_appl_batch'
                                    caption: 'CTS Cheque Batch'
                                    view: {
                                        id: 'Default view'
                                        key: {
                                            name: 'NULL'
                                        }
                                    }
                                    sys_domain: 'global'
                                }
                            }
                            element: 'batch_id'
                            position: '1'
                        }
                    },
                    {
                        table: 'sn_glider_source_artifact'
                        id: 'fbf20df360aa487e94a1386136f45dbb'
                        key: {
                            name: 'x_2093808_cts_appl_cheque_ocr.do - BYOUI Files'
                        }
                    },
                    {
                        table: 'sys_documentation'
                        id: 'fe447fb8fcdc41db9d7cc464368a4b8a'
                        key: {
                            name: 'x_2093808_cts_appl_record'
                            element: 'verified_at'
                            language: 'en'
                        }
                    },
                ]
            }
        }
    }
}
